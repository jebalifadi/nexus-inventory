package com.nexus.core.alert;

import com.nexus.core.alert.Alerts.LowStock;
import com.nexus.core.alert.Alerts.WarrantyEnding;
import com.nexus.core.catalog.CatalogService;
import com.nexus.core.catalog.Product;
import com.nexus.core.purchase.Purchase;
import com.nexus.core.purchase.PurchaseService;
import com.nexus.core.report.MissingRate;
import com.nexus.core.report.ReportPosition;
import com.nexus.core.report.ReportService;
import com.nexus.core.sale.Sale;
import com.nexus.core.sale.SaleLine;
import com.nexus.core.sale.SaleService;
import com.nexus.core.settings.BusinessSettings;
import com.nexus.core.settings.BusinessSettingsService;
import com.nexus.core.stock.InventoryLot;
import com.nexus.core.stock.InventoryUnit;
import com.nexus.core.stock.StockService;
import com.nexus.core.stock.UnitStatus;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Works out what needs attention. Nothing is stored: alerts appear and clear as the business changes. */
@Service
public class AlertService {

    private static final Set<UnitStatus> ON_THE_WAY = Set.of(UnitStatus.PURCHASED, UnitStatus.IN_TRANSIT);

    private final StockService stock;
    private final CatalogService catalog;
    private final SaleService sales;
    private final PurchaseService purchases;
    private final ReportService reports;
    private final BusinessSettingsService settings;

    AlertService(StockService stock, CatalogService catalog, SaleService sales, PurchaseService purchases,
                 ReportService reports, BusinessSettingsService settings) {
        this.stock = stock;
        this.catalog = catalog;
        this.sales = sales;
        this.purchases = purchases;
        this.reports = reports;
        this.settings = settings;
    }

    @Transactional(readOnly = true)
    public Alerts current(String currency) {
        BusinessSettings limits = settings.current();
        List<Sale> allSales = sales.listSales();
        Map<Long, Product> products = new HashMap<>();
        catalog.listProducts(null).forEach(p -> products.put(p.id(), p));

        ReportPosition position = reports.position(currency);
        List<ReportPosition.Row> owedToYou = overdue(position.owedToYou());
        List<ReportPosition.Row> youOwe = overdue(position.youOwe());
        List<MissingRate> missing = position.missingRates();
        return new Alerts(position.currency(), limits.lowStockLimit(), limits.paymentReminderDays(),
                limits.warrantyAlertDays(), lowStock(limits.lowStockLimit(), allSales, products), owedToYou, youOwe,
                warrantiesEnding(limits.warrantyAlertDays(), allSales, products), missing);
    }

    private static List<ReportPosition.Row> overdue(ReportPosition.OpenBalances balances) {
        return balances.rows().stream()
                .filter(ReportPosition.Row::overdue)
                .sorted(Comparator.comparingLong(ReportPosition.Row::daysOpen).reversed())
                .toList();
    }

    private List<LowStock> lowStock(int limit, List<Sale> allSales, Map<Long, Product> products) {
        Map<Long, int[]> pieces = new HashMap<>(); // [in stock, on the way]
        // A product only counts once the business has dealt in it: a new catalog entry is not "running out".
        Set<Long> dealtIn = new HashSet<>();
        for (InventoryUnit unit : stock.listUnits()) {
            dealtIn.add(unit.productId());
            int[] count = pieces.computeIfAbsent(unit.productId(), id -> new int[2]);
            if (unit.status().isInStock()) {
                count[0]++;
            } else if (ON_THE_WAY.contains(unit.status())) {
                count[1]++;
            }
        }
        for (InventoryLot lot : stock.listLots()) {
            dealtIn.add(lot.productId());
            int[] count = pieces.computeIfAbsent(lot.productId(), id -> new int[2]);
            if ("IN_STOCK".equals(lot.status())) {
                count[0] += lot.quantityRemaining();
            } else if ("IN_TRANSIT".equals(lot.status())) {
                count[1] += lot.quantityRemaining();
            }
        }
        allSales.forEach(s -> s.lines().forEach(l -> dealtIn.add(l.productId())));
        for (Purchase purchase : purchases.listPurchases()) {
            purchase.lines().forEach(l -> dealtIn.add(l.productId()));
        }

        List<LowStock> low = new ArrayList<>();
        for (long productId : dealtIn) {
            Product product = products.get(productId);
            int[] count = pieces.getOrDefault(productId, new int[2]);
            if (product != null && count[0] + count[1] <= limit) {
                low.add(new LowStock(productId, product.sku(), product.displayName(), count[0], count[1]));
            }
        }
        low.sort(Comparator.comparingInt((LowStock l) -> l.inStock() + l.onTheWay()).thenComparing(LowStock::sku));
        return low;
    }

    private static List<WarrantyEnding> warrantiesEnding(int days, List<Sale> allSales, Map<Long, Product> products) {
        LocalDate today = LocalDate.now();
        LocalDate until = today.plusDays(days);
        List<WarrantyEnding> ending = new ArrayList<>();
        for (Sale sale : allSales) {
            for (SaleLine line : sale.lines()) {
                LocalDate end = line.warrantyEndDate();
                if (end == null || end.isBefore(today) || end.isAfter(until)
                        || line.returnedQuantity() >= line.quantity()) {
                    continue;
                }
                Product product = products.get(line.productId());
                ending.add(new WarrantyEnding(sale.publicId(), sale.customerName(), line.productId(),
                        product == null ? null : product.sku(), product == null ? null : product.displayName(),
                        line.unitId(), end, ChronoUnit.DAYS.between(today, end)));
            }
        }
        ending.sort(Comparator.comparing(WarrantyEnding::endDate));
        return ending;
    }
}
