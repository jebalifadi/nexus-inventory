package com.nexus.core.report;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.nexus.core.catalog.CatalogService;
import com.nexus.core.catalog.Category;
import com.nexus.core.catalog.Product;
import com.nexus.core.catalog.TrackingMode;
import com.nexus.core.expense.ExpenseCategory;
import com.nexus.core.expense.ExpenseService;
import com.nexus.core.money.Money;
import com.nexus.core.purchase.NewPurchaseLine;
import com.nexus.core.purchase.Purchase;
import com.nexus.core.purchase.PurchaseService;
import com.nexus.core.purchase.Supplier;
import com.nexus.core.report.AnalyticsReport.Dimension;
import com.nexus.core.report.AnalyticsReport.Row;
import com.nexus.core.sale.Customer;
import com.nexus.core.sale.NewSaleLine;
import com.nexus.core.sale.Sale;
import com.nexus.core.sale.SaleService;
import com.nexus.core.shared.BusinessRuleException;
import com.nexus.core.stock.Location;
import com.nexus.core.stock.StockService;
import com.nexus.core.warranty.WarrantyService;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.TestPropertySource;

/** The analytics page's figures. Dates far back: the test classes share one database. */
@SpringBootTest
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:tc:postgresql:18-alpine:///nexus",
        "spring.datasource.username=test",
        "spring.datasource.password=test"
})
class AnalyticsIntegrationTest {

    @Autowired
    private CatalogService catalog;

    @Autowired
    private StockService stock;

    @Autowired
    private SaleService sales;

    @Autowired
    private PurchaseService purchases;

    @Autowired
    private ExpenseService expenses;

    @Autowired
    private WarrantyService warranty;

    @Autowired
    private AnalyticsService analytics;

    @Autowired
    private ReportService reports;

    private static final LocalDate JANUARY = LocalDate.of(2015, 1, 20);
    private static final LocalDate MARCH = LocalDate.of(2015, 3, 5);
    private static final LocalDate FROM = LocalDate.of(2015, 1, 1);
    private static final LocalDate TO = LocalDate.of(2015, 3, 31);

    @Test
    void grossAndNetProfitAreSeparateAndEveryBreakdownAddsUp() {
        Category cables = catalog.createCategory("AN cables", TrackingMode.LOT, List.of());
        Product usb = catalog.createProduct(cables.id(), "AN-USB", Map.of());
        Product hdmi = catalog.createProduct(cables.id(), "AN-HDMI", Map.of());
        Location shop = stock.createLocation("AN shop", "Germany");
        Supplier supplier = purchases.createSupplier("AN supplier", "Germany", null, null);
        Customer customer = sales.createCustomer("AN customer", null, null, null, null);
        purchases.createPurchase(supplier.id(), LocalDate.of(2015, 1, 10), "EUR", null, List.of(
                new NewPurchaseLine(usb.id(), shop.id(), 10, "4", null),
                new NewPurchaseLine(hdmi.id(), shop.id(), 10, "2", null)));

        // 5 USB at 10, one returned: 4 sold, 40 revenue, 4 x (10 - 4) = 24 gross, sold 10 days after arriving.
        Sale first = sales.createSale(customer.id(), shop.id(), JANUARY, "EUR", null,
                List.of(new NewSaleLine(null, usb.id(), 5, "10", 0, null)));
        sales.returnGoods(first.publicId(), 1, 1);
        // 1 HDMI at 5 in March: 3 gross, for a walk-in.
        sales.createSale(null, shop.id(), MARCH, "EUR", null,
                List.of(new NewSaleLine(null, hdmi.id(), 1, "5", 0, null)));
        expenses.addExpense(ExpenseCategory.OTHER, Money.of("7", "EUR"), LocalDate.of(2015, 2, 2), "Rent", null, null);

        AnalyticsReport report = analytics.report(FROM, TO, null, null, "EUR");

        assertThat(report.kpis().revenue()).isEqualTo(Money.of("45", "EUR"));
        assertThat(report.kpis().grossProfit()).isEqualTo(Money.of("27", "EUR"));
        assertThat(report.kpis().netProfit()).isEqualTo(Money.of("20", "EUR")); // 27 - 7
        assertThat(report.kpis().marginPercent()).isEqualByComparingTo("60.0");
        assertThat(report.kpis().itemsSold()).isEqualTo(5);
        assertThat(report.kpis().averageDaysToSell()).isGreaterThan(java.math.BigDecimal.TEN);
        assertThat(report.previous()).isNull();

        // Every way of slicing the same sales reaches the same gross profit.
        for (Dimension dimension : Dimension.values()) {
            Money total = report.breakdowns().get(dimension).stream().map(Row::profit).reduce(Money.zero("EUR"), Money::plus);
            assertThat(total).as(dimension.name()).isEqualTo(Money.of("27", "EUR"));
        }
        Row usbRow = report.breakdowns().get(Dimension.PRODUCT).get(0);
        assertThat(usbRow.sku()).isEqualTo("AN-USB");
        assertThat(usbRow.sold()).isEqualTo(4);
        assertThat(usbRow.cost()).isEqualTo(Money.of("16", "EUR"));
        assertThat(usbRow.marginPercent()).isEqualByComparingTo("60.0");
        assertThat(report.breakdowns().get(Dimension.CUSTOMER)).extracting(Row::name).containsExactly("AN customer", null);
        assertThat(report.breakdowns().get(Dimension.SUPPLIER)).extracting(Row::name).containsExactly("AN supplier");
        assertThat(report.breakdowns().get(Dimension.LOCATION)).extracting(Row::name).containsExactly("AN shop");

        // Clicking a row lists its sales.
        assertThat(analytics.salesOf(Dimension.PRODUCT, usbRow.key(), FROM, TO, "EUR")).singleElement().satisfies(entry -> {
            assertThat(entry.saleId()).isEqualTo(first.publicId());
            assertThat(entry.quantity()).isEqualTo(4);
            assertThat(entry.revenue()).isEqualTo(Money.of("40", "EUR"));
            assertThat(entry.profit()).isEqualTo(Money.of("24", "EUR"));
        });

        // One piece of five came back, so the supplier's rate is 1 of 6 sold.
        AnalyticsReport.SupplierQuality quality = report.supplierQuality().get(0);
        assertThat(quality.sold()).isEqualTo(6);
        assertThat(quality.returned()).isEqualTo(1);
        assertThat(quality.ratePercent()).isEqualByComparingTo("16.7");

        // The chart: starts at the first sale, an empty month in the middle stays, net matches the dashboard.
        Trend monthly = reports.trend(LocalDate.of(2014, 11, 1), TO, Trend.Grouping.MONTH, "EUR");
        assertThat(monthly.buckets()).extracting(b -> b.start().toString())
                .containsExactly("2015-01-01", "2015-02-01", "2015-03-01");
        assertThat(monthly.buckets().get(1).revenue()).isEqualTo(Money.zero("EUR"));
        assertThat(monthly.buckets().get(1).netProfit()).isEqualTo(Money.of("-7", "EUR"));
        assertThat(monthly.buckets().get(0).grossProfit()).isEqualTo(Money.of("24", "EUR"));
        assertThat(monthly.buckets().get(2).netProfit()).isEqualTo(
                reports.summarize(LocalDate.of(2015, 3, 1), TO, "EUR").profit());

        Trend weekly = reports.trend(FROM, TO, Trend.Grouping.WEEK, "EUR");
        assertThat(weekly.buckets().get(0).start()).isEqualTo(LocalDate.of(2015, 1, 19)); // a Monday
        Trend daily = reports.trend(JANUARY, JANUARY.plusDays(1), Trend.Grouping.DAY, "EUR");
        assertThat(daily.buckets()).hasSize(2);
        assertThatThrownBy(() -> reports.trend(LocalDate.of(2000, 1, 1), TO, Trend.Grouping.DAY, "EUR"))
                .isInstanceOf(BusinessRuleException.class);

        // Comparing with the period before.
        AnalyticsReport compared = analytics.report(LocalDate.of(2015, 3, 1), TO, FROM, LocalDate.of(2015, 1, 31), "EUR");
        assertThat(compared.previous().revenue()).isEqualTo(Money.of("40", "EUR"));
    }

    @Test
    void warrantyClaimsCountAgainstTheSupplierAndStockIsListedByLocation() {
        LocalDate day = LocalDate.of(2014, 6, 10);
        Category phones = catalog.createCategory("AN2 phones", TrackingMode.UNIT, List.of());
        Product phone = catalog.createProduct(phones.id(), "AN2-PHONE", Map.of());
        Location shop = stock.createLocation("AN2 shop", "Germany");
        Supplier supplier = purchases.createSupplier("AN2 supplier", "Germany", null, null);
        Purchase bought = purchases.createPurchase(supplier.id(), day.minusDays(4), "EUR", null, List.of(
                new NewPurchaseLine(phone.id(), shop.id(), 3, "100", null)));
        List<String> units = bought.lines().get(0).unitIds();
        Sale sale = sales.createSale(null, shop.id(), day, "EUR", null,
                List.of(new NewSaleLine(units.get(0), null, null, "150", 365, null)));
        sales.createSale(null, shop.id(), day, "EUR", null,
                List.of(new NewSaleLine(units.get(1), null, null, "150", 0, null)));
        warranty.openClaim(sale.publicId(), 1, null, day.plusDays(2), "Screen", null);

        AnalyticsReport report = analytics.report(day, day.plusDays(30), null, null, "EUR");

        assertThat(report.kpis().averageDaysToSell()).isEqualByComparingTo("4.0");
        assertThat(report.supplierQuality()).singleElement().satisfies(q -> {
            assertThat(q.name()).isEqualTo("AN2 supplier");
            assertThat(q.sold()).isEqualTo(2);
            assertThat(q.warrantyClaims()).isEqualTo(1);
            assertThat(q.ratePercent()).isEqualByComparingTo("50.0");
        });
        assertThat(report.stockByLocation()).filteredOn(s -> "AN2 shop".equals(s.name())).singleElement().satisfies(s -> {
            assertThat(s.pieces()).isEqualTo(1);
            assertThat(s.value()).isEqualTo(Money.of("100", "EUR"));
        });
    }

    @Test
    void slowStockListsOnlyGoodsOlderThanTheLimit() {
        Category bags = catalog.createCategory("AN bags", TrackingMode.LOT, List.of());
        Product old = catalog.createProduct(bags.id(), "AN-OLD", Map.of());
        Product fresh = catalog.createProduct(bags.id(), "AN-FRESH", Map.of());
        Location shop = stock.createLocation("AN shelf", "Germany");
        stock.receiveLot(old.id(), shop.id(), 3, Money.of("2", "EUR"), LocalDate.now().minusDays(200));
        stock.receiveLot(fresh.id(), shop.id(), 3, Money.of("2", "EUR"), LocalDate.now().minusDays(5));

        SlowStock result = analytics.report(LocalDate.now(), LocalDate.now(), null, null, "EUR").slowStock();

        assertThat(result.days()).isEqualTo(90);
        assertThat(result.products()).extracting(SlowStock.Row::sku).contains("AN-OLD").doesNotContain("AN-FRESH");
        SlowStock.Row row = result.products().stream().filter(r -> "AN-OLD".equals(r.sku())).findFirst().orElseThrow();
        assertThat(row.quantity()).isEqualTo(3);
        assertThat(row.daysInStock()).isEqualTo(200);
        assertThat(row.value()).isEqualTo(Money.of("6", "EUR"));
    }

    @Test
    void aProductNamedOnlyByItsSkuIsShownByItsDetails() {
        assertThat(new Product(1L, 1L, "IPH-13", "IPH-13", Map.of("modell", "iPhone 13")).displayName()).isEqualTo("iPhone 13");
        assertThat(new Product(1L, 1L, "IPH-13", "iPhone 13 Pro", Map.of("modell", "iPhone 13")).displayName()).isEqualTo("iPhone 13 Pro");
        assertThat(new Product(1L, 1L, "IPH-13", "IPH-13", Map.of()).displayName()).isEqualTo("IPH-13");
    }
}
