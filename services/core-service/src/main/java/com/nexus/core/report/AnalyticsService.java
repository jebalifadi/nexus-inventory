package com.nexus.core.report;

import com.nexus.core.catalog.CatalogService;
import com.nexus.core.catalog.Category;
import com.nexus.core.catalog.Product;
import com.nexus.core.fx.ExchangeRateService;
import com.nexus.core.money.Money;
import com.nexus.core.purchase.Purchase;
import com.nexus.core.purchase.PurchaseLine;
import com.nexus.core.purchase.PurchaseService;
import com.nexus.core.report.AnalyticsReport.Dimension;
import com.nexus.core.report.AnalyticsReport.Kpis;
import com.nexus.core.report.AnalyticsReport.LocationStock;
import com.nexus.core.report.AnalyticsReport.Row;
import com.nexus.core.report.AnalyticsReport.SaleEntry;
import com.nexus.core.report.AnalyticsReport.SupplierQuality;
import com.nexus.core.sale.Sale;
import com.nexus.core.sale.SaleAllocation;
import com.nexus.core.sale.SaleLine;
import com.nexus.core.sale.SaleService;
import com.nexus.core.settings.BusinessSettingsService;
import com.nexus.core.stock.InventoryLot;
import com.nexus.core.stock.InventoryUnit;
import com.nexus.core.stock.Location;
import com.nexus.core.stock.StockService;
import com.nexus.core.warranty.ClaimResolution;
import com.nexus.core.warranty.WarrantyClaim;
import com.nexus.core.warranty.WarrantyService;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** What sells, what earns, who buys, who supplies and what sits on the shelf. */
@Service
public class AnalyticsService {

    private static final String NONE = "none";
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    private final SaleService sales;
    private final PurchaseService purchases;
    private final CatalogService catalog;
    private final StockService stock;
    private final WarrantyService warranty;
    private final ExchangeRateService rates;
    private final ReportService reports;
    private final BusinessSettingsService settings;

    AnalyticsService(SaleService sales, PurchaseService purchases, CatalogService catalog, StockService stock,
                     WarrantyService warranty, ExchangeRateService rates, ReportService reports,
                     BusinessSettingsService settings) {
        this.sales = sales;
        this.purchases = purchases;
        this.catalog = catalog;
        this.stock = stock;
        this.warranty = warranty;
        this.rates = rates;
        this.settings = settings;
        this.reports = reports;
    }

    /**
     * @param compareFrom first day of the period to compare with; null for no comparison
     * @param compareTo   last day of the period to compare with
     */
    @Transactional(readOnly = true)
    public AnalyticsReport report(LocalDate from, LocalDate to, LocalDate compareFrom, LocalDate compareTo,
                                  String currency) {
        ReportPeriod period = new ReportPeriod(from, to);
        ReportConverter converter = new ReportConverter(rates, currency);
        Lookups lookups = new Lookups();
        List<Sale> allSales = sales.listSales();
        List<Sale> inPeriod = period.keep(allSales, Sale::saleDate);

        Map<Dimension, Map<String, Totals>> grouped = new EnumMap<>(Dimension.class);
        for (Dimension dimension : Dimension.values()) {
            grouped.put(dimension, new LinkedHashMap<>());
        }
        for (Sale sale : inPeriod) {
            for (SaleLine line : sale.lines()) {
                Amounts amounts = Amounts.of(sale, line, converter);
                for (Dimension dimension : Dimension.values()) {
                    for (Slice slice : lookups.slices(dimension, sale, line)) {
                        grouped.get(dimension)
                                .computeIfAbsent(slice.key(), key -> new Totals(slice, converter.zero()))
                                .add(amounts, slice);
                    }
                }
            }
        }
        Map<Dimension, List<Row>> breakdowns = new EnumMap<>(Dimension.class);
        grouped.forEach((dimension, totals) -> breakdowns.put(dimension, totals.values().stream()
                .map(Totals::row)
                .sorted(Comparator.comparing((Row r) -> r.profit().amount()).reversed())
                .toList()));

        ReportSummary summary = reports.summarize(from, to, currency);
        Kpis kpis = kpis(summary, inPeriod, lookups);
        Kpis previous = null;
        List<MissingRate> previousMissing = List.of();
        if (compareFrom != null && compareTo != null) {
            ReportSummary before = reports.summarize(compareFrom, compareTo, currency);
            previous = kpis(before, new ReportPeriod(compareFrom, compareTo).keep(allSales, Sale::saleDate), lookups);
            previousMissing = before.missingRates();
        }
        List<LocationStock> stockByLocation = stockByLocation(converter, lookups);
        SlowStock slow = slowStock(converter, lookups);
        return new AnalyticsReport(converter.target(), kpis, previous, breakdowns, supplierQuality(inPeriod, lookups),
                stockByLocation, slow, earliest(converter.missing(), summary.missingRates(), previousMissing));
    }

    /** The sale lines behind one row of a breakdown. */
    @Transactional(readOnly = true)
    public List<SaleEntry> salesOf(Dimension dimension, String key, LocalDate from, LocalDate to, String currency) {
        ReportPeriod period = new ReportPeriod(from, to);
        ReportConverter converter = new ReportConverter(rates, currency);
        Lookups lookups = new Lookups();
        List<SaleEntry> entries = new ArrayList<>();
        for (Sale sale : period.keep(sales.listSales(), Sale::saleDate)) {
            for (SaleLine line : sale.lines()) {
                for (Slice slice : lookups.slices(dimension, sale, line)) {
                    if (slice.key().equals(key)) {
                        Amounts a = Amounts.of(sale, line, converter);
                        Product product = lookups.products.get(line.productId());
                        entries.add(new SaleEntry(sale.publicId(), sale.saleDate(), sale.customerName(),
                                product == null ? null : product.displayName(), product == null ? null : product.sku(),
                                slice.share(a.sold()), slice.share(a.revenue()), slice.share(a.cost()),
                                slice.share(a.profit())));
                    }
                }
            }
        }
        entries.sort(Comparator.comparing(SaleEntry::date).reversed());
        return entries;
    }

    private static Kpis kpis(ReportSummary summary, List<Sale> sold, Lookups lookups) {
        int items = 0;
        long pieceDays = 0;
        long pieces = 0;
        for (Sale sale : sold) {
            for (SaleLine line : sale.lines()) {
                items += line.quantity() - line.returnedQuantity();
                if (line.unitId() != null) {
                    InventoryUnit unit = lookups.units.get(line.unitId());
                    if (unit != null) {
                        pieceDays += daysBetween(unit.receivedDate(), sale.saleDate());
                        pieces++;
                    }
                }
                for (SaleAllocation allocation : line.allocations()) {
                    InventoryLot lot = lookups.lots.get(allocation.lotId());
                    if (lot != null) {
                        pieceDays += daysBetween(lot.receivedDate(), sale.saleDate()) * allocation.quantity();
                        pieces += allocation.quantity();
                    }
                }
            }
        }
        BigDecimal average = pieces == 0 ? null
                : BigDecimal.valueOf(pieceDays).divide(BigDecimal.valueOf(pieces), 1, RoundingMode.HALF_UP);
        return new Kpis(summary.revenue(), summary.grossProfit(), summary.profit(),
                percent(summary.grossProfit().amount(), summary.revenue().amount()), items, average,
                summary.unknownProfitCount());
    }

    private static long daysBetween(LocalDate received, LocalDate sold) {
        return Math.max(0, ChronoUnit.DAYS.between(received, sold));
    }

    private List<SupplierQuality> supplierQuality(List<Sale> inPeriod, Lookups lookups) {
        Map<String, int[]> counts = new LinkedHashMap<>(); // [sold, returned, claims]
        Map<String, String> names = new HashMap<>();
        Map<String, Sale> salesById = new HashMap<>();
        for (Sale sale : inPeriod) {
            salesById.put(sale.publicId(), sale);
            for (SaleLine line : sale.lines()) {
                for (Slice slice : lookups.slices(Dimension.SUPPLIER, sale, line)) {
                    int[] c = counts.computeIfAbsent(slice.key(), k -> new int[3]);
                    names.put(slice.key(), slice.name());
                    c[0] += slice.share(line.quantity());
                    c[1] += slice.share(line.returnedQuantity());
                }
            }
        }
        for (WarrantyClaim claim : warranty.listClaims()) {
            Sale sale = salesById.get(claim.saleId());
            // A refund takes the goods back, so it is already counted as a return.
            if (sale == null || claim.resolution() == ClaimResolution.REJECTED
                    || claim.resolution() == ClaimResolution.REFUNDED) {
                continue;
            }
            sale.lines().stream().filter(l -> l.lineNo() == claim.lineNo()).findFirst().ifPresent(line -> {
                for (Slice slice : lookups.slices(Dimension.SUPPLIER, sale, line)) {
                    counts.computeIfAbsent(slice.key(), k -> new int[3])[2] += slice.share(claim.quantity());
                }
            });
        }
        return counts.entrySet().stream()
                .map(e -> new SupplierQuality(e.getKey(), names.get(e.getKey()), e.getValue()[0], e.getValue()[1],
                        e.getValue()[2],
                        percent(BigDecimal.valueOf(e.getValue()[1] + (long) e.getValue()[2]), BigDecimal.valueOf(e.getValue()[0]))))
                .sorted(Comparator.comparing(SupplierQuality::ratePercent,
                        Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();
    }

    private List<LocationStock> stockByLocation(ReportConverter converter, Lookups lookups) {
        LocalDate today = LocalDate.now();
        Map<Long, Waiting> byLocation = new LinkedHashMap<>();
        for (InventoryUnit unit : lookups.units.values()) {
            if (unit.status().isInStock()) {
                byLocation.computeIfAbsent(unit.locationId(), id -> new Waiting(converter.zero()))
                        .add(1, unit.receivedDate(), converter.convertOrZero(unit.unitCost(), today));
            }
        }
        for (InventoryLot lot : lookups.lots.values()) {
            if ("IN_STOCK".equals(lot.status()) && lot.quantityRemaining() > 0) {
                byLocation.computeIfAbsent(lot.locationId(), id -> new Waiting(converter.zero()))
                        .add(lot.quantityRemaining(), lot.receivedDate(),
                                converter.convertOrZero(lot.unitCost().times(lot.quantityRemaining()), today));
            }
        }
        return byLocation.entrySet().stream()
                .map(e -> {
                    Location location = lookups.locations.get(e.getKey());
                    return new LocationStock(e.getKey(), location == null ? null : location.name(), e.getValue().quantity,
                            e.getValue().value);
                })
                .sorted(Comparator.comparing((LocationStock s) -> s.value().amount()).reversed())
                .toList();
    }

    private SlowStock slowStock(ReportConverter converter, Lookups lookups) {
        LocalDate today = LocalDate.now();
        int limit = settings.current().slowStockDays();
        LocalDate cutoff = today.minusDays(limit);
        Map<Long, Waiting> byProduct = new LinkedHashMap<>();
        lookups.units.values().stream()
                .filter(u -> u.status().isInStock() && u.receivedDate().isBefore(cutoff))
                .forEach(u -> byProduct.computeIfAbsent(u.productId(), id -> new Waiting(converter.zero()))
                        .add(1, u.receivedDate(), converter.convertOrZero(u.unitCost(), today)));
        lookups.lots.values().stream()
                .filter(l -> "IN_STOCK".equals(l.status()) && l.quantityRemaining() > 0
                        && l.receivedDate().isBefore(cutoff))
                .forEach(l -> byProduct.computeIfAbsent(l.productId(), id -> new Waiting(converter.zero()))
                        .add(l.quantityRemaining(), l.receivedDate(),
                                converter.convertOrZero(l.unitCost().times(l.quantityRemaining()), today)));
        List<SlowStock.Row> rows = new ArrayList<>();
        byProduct.forEach((id, w) -> {
            Product product = lookups.products.get(id);
            rows.add(new SlowStock.Row(id, product == null ? null : product.sku(),
                    product == null ? null : product.displayName(), w.quantity, w.oldest,
                    ChronoUnit.DAYS.between(w.oldest, today), w.value));
        });
        rows.sort(Comparator.comparing(SlowStock.Row::oldest));
        return new SlowStock(converter.target(), limit, rows, List.of());
    }

    @SafeVarargs
    private static List<MissingRate> earliest(List<MissingRate>... lists) {
        Map<String, MissingRate> merged = new TreeMap<>();
        for (List<MissingRate> list : lists) {
            for (MissingRate rate : list) {
                merged.merge(rate.from(), rate, (a, b) -> a.neededBy().isBefore(b.neededBy()) ? a : b);
            }
        }
        return List.copyOf(merged.values());
    }

    private static BigDecimal percent(BigDecimal part, BigDecimal whole) {
        return whole.signum() <= 0 ? null : part.multiply(HUNDRED).divide(whole, 1, RoundingMode.HALF_UP);
    }

    /** One sale line in the report's currency, after returns. */
    private record Amounts(int sold, Money revenue, Money cost, Money profit) {

        static Amounts of(Sale sale, SaleLine line, ReportConverter converter) {
            Money net = line.lineTotal().minus(line.unitPrice().times(line.returnedQuantity()));
            return new Amounts(line.quantity() - line.returnedQuantity(),
                    converter.convertOrZero(net, sale.saleDate()),
                    line.cost() == null ? null : converter.convert(line.cost(), sale.saleDate()).orElse(null),
                    line.profit() == null ? null : converter.convert(line.profit(), sale.saleDate()).orElse(null));
        }
    }

    /** The part of a sale line that belongs to a row: all of it, except when a batch came from several suppliers. */
    private record Slice(String key, String name, String sku, int pieces, int ofPieces) {

        int share(int quantity) {
            return ofPieces == 0 ? 0 : Math.round((float) quantity * pieces / ofPieces);
        }

        Money share(Money amount) {
            if (amount == null || ofPieces == 0) {
                return amount;
            }
            return new Money(amount.amount().multiply(BigDecimal.valueOf(pieces))
                    .divide(BigDecimal.valueOf(ofPieces), 8, RoundingMode.HALF_UP), amount.currency());
        }
    }

    /** The names and links a report needs, read once per report. */
    private final class Lookups {

        final Map<Long, Product> products = new HashMap<>();
        final Map<Long, String> categories = new HashMap<>();
        final Map<Long, Location> locations = new HashMap<>();
        final Map<String, InventoryUnit> units = new LinkedHashMap<>();
        final Map<String, InventoryLot> lots = new LinkedHashMap<>();
        final Map<String, Purchase> purchaseOfStock = new HashMap<>();

        Lookups() {
            catalog.listProducts(null).forEach(p -> products.put(p.id(), p));
            catalog.listCategories().forEach((Category c) -> categories.put(c.id(), c.name()));
            stock.listLocations().forEach(l -> locations.put(l.id(), l));
            stock.listUnits().forEach(u -> units.put(u.publicId(), u));
            stock.listLots().forEach(l -> lots.put(l.publicId(), l));
            for (Purchase purchase : purchases.listPurchases()) {
                for (PurchaseLine line : purchase.lines()) {
                    line.unitIds().forEach(id -> purchaseOfStock.put(id, purchase));
                    if (line.lotId() != null) {
                        purchaseOfStock.put(line.lotId(), purchase);
                    }
                }
            }
        }

        List<Slice> slices(Dimension dimension, Sale sale, SaleLine line) {
            int all = line.quantity();
            return switch (dimension) {
                case PRODUCT -> {
                    Product product = products.get(line.productId());
                    yield List.of(new Slice(String.valueOf(line.productId()),
                            product == null ? null : product.displayName(), product == null ? null : product.sku(), all, all));
                }
                case CATEGORY -> {
                    Product product = products.get(line.productId());
                    Long id = product == null ? null : product.categoryId();
                    yield List.of(new Slice(id == null ? NONE : id.toString(), id == null ? null : categories.get(id), null, all, all));
                }
                case LOCATION -> {
                    Location location = locations.get(sale.locationId());
                    yield List.of(new Slice(String.valueOf(sale.locationId()), location == null ? null : location.name(), null, all, all));
                }
                case CUSTOMER -> List.of(new Slice(sale.customerId() == null ? NONE : sale.customerId().toString(),
                        sale.customerName(), null, all, all));
                case SUPPLIER -> supplierSlices(line);
            };
        }

        private List<Slice> supplierSlices(SaleLine line) {
            Map<String, Integer> pieces = new LinkedHashMap<>();
            Map<String, String> names = new HashMap<>();
            if (line.unitId() != null) {
                addSupplier(line.unitId(), line.quantity(), pieces, names);
            }
            for (SaleAllocation allocation : line.allocations()) {
                addSupplier(allocation.lotId(), allocation.quantity(), pieces, names);
            }
            int whole = pieces.values().stream().mapToInt(Integer::intValue).sum();
            if (whole == 0) {
                return List.of(new Slice(NONE, null, null, line.quantity(), line.quantity()));
            }
            return pieces.entrySet().stream()
                    .map(e -> new Slice(e.getKey(), names.get(e.getKey()), null, e.getValue(), whole))
                    .toList();
        }

        private void addSupplier(String stockId, int quantity, Map<String, Integer> pieces, Map<String, String> names) {
            Optional<Purchase> purchase = Optional.ofNullable(purchaseOfStock.get(stockId));
            String key = purchase.map(p -> p.supplierId().toString()).orElse(NONE);
            pieces.merge(key, quantity, Integer::sum);
            purchase.ifPresent(p -> names.put(key, p.supplierName()));
        }
    }

    private static final class Totals {
        private final String key;
        private final String name;
        private final String sku;
        private int sold;
        private Money revenue;
        private Money cost;
        private Money profit;
        private boolean unknownProfit;

        Totals(Slice slice, Money zero) {
            key = slice.key();
            name = slice.name();
            sku = slice.sku();
            revenue = zero;
            cost = zero;
            profit = zero;
        }

        void add(Amounts amounts, Slice slice) {
            sold += slice.share(amounts.sold());
            revenue = revenue.plus(slice.share(amounts.revenue()));
            if (amounts.cost() == null || amounts.profit() == null) {
                unknownProfit = true;
            } else {
                cost = cost.plus(slice.share(amounts.cost()));
                profit = profit.plus(slice.share(amounts.profit()));
            }
        }

        Row row() {
            return new Row(key, name, sku, sold, revenue, cost, profit, percent(profit.amount(), revenue.amount()),
                    unknownProfit);
        }
    }

    private static final class Waiting {
        private int quantity;
        private LocalDate oldest;
        private Money value;

        Waiting(Money zero) {
            value = zero;
        }

        void add(int pieces, LocalDate received, Money cost) {
            quantity += pieces;
            value = value.plus(cost);
            if (oldest == null || received.isBefore(oldest)) {
                oldest = received;
            }
        }
    }
}
