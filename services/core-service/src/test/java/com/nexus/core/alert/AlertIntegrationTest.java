package com.nexus.core.alert;

import static org.assertj.core.api.Assertions.assertThat;

import com.nexus.core.catalog.CatalogService;
import com.nexus.core.catalog.Category;
import com.nexus.core.catalog.Product;
import com.nexus.core.catalog.TrackingMode;
import com.nexus.core.money.Money;
import com.nexus.core.report.ReportPosition;
import com.nexus.core.sale.NewSaleLine;
import com.nexus.core.sale.Sale;
import com.nexus.core.sale.SaleService;
import com.nexus.core.stock.InventoryLot;
import com.nexus.core.stock.Location;
import com.nexus.core.stock.StockService;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.TestPropertySource;

/** Low stock, overdue money and warranties about to end. The test classes share one database, so each looks at its own SKUs. */
@SpringBootTest
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:tc:postgresql:18-alpine:///nexus",
        "spring.datasource.username=test",
        "spring.datasource.password=test"
})
class AlertIntegrationTest {

    @Autowired
    private CatalogService catalog;

    @Autowired
    private StockService stock;

    @Autowired
    private SaleService sales;

    @Autowired
    private AlertService alerts;

    @Test
    void lowStockIgnoresNewProductsAndKnowsWhatIsPlenty() {
        Category cables = catalog.createCategory("AL cables", TrackingMode.LOT, List.of());
        Product plenty = catalog.createProduct(cables.id(), "AL-PLENTY", Map.of());
        Product few = catalog.createProduct(cables.id(), "AL-FEW", Map.of());
        Product soldOut = catalog.createProduct(cables.id(), "AL-OUT", Map.of());
        catalog.createProduct(cables.id(), "AL-NEW", Map.of());
        Location shop = stock.createLocation("AL shop", "Germany");
        LocalDate day = LocalDate.now().minusDays(1);
        stock.receiveLot(plenty.id(), shop.id(), 6, Money.of("1", "EUR"), day);
        stock.receiveLot(few.id(), shop.id(), 5, Money.of("1", "EUR"), day);
        InventoryLot lost = stock.receiveLot(soldOut.id(), shop.id(), 2, Money.of("1", "EUR"), day);
        sales.createSale(null, shop.id(), day, "EUR", null,
                List.of(new NewSaleLine(null, soldOut.id(), 2, "3", 0, null)));

        List<Alerts.LowStock> low = alerts.current("EUR").lowStock();

        assertThat(low).extracting(Alerts.LowStock::sku).contains("AL-FEW", "AL-OUT").doesNotContain("AL-PLENTY", "AL-NEW");
        assertThat(low.stream().filter(l -> "AL-OUT".equals(l.sku())).findFirst().orElseThrow().inStock())
                .as("batch %s is sold out", lost.publicId()).isZero();
    }

    @Test
    void reportsOverdueMoneyAndWarrantiesAboutToEnd() {
        Category phones = catalog.createCategory("AL phones", TrackingMode.UNIT, List.of());
        Product phone = catalog.createProduct(phones.id(), "AL-PHONE", Map.of());
        Location shop = stock.createLocation("AL counter", "Germany");
        LocalDate received = LocalDate.now().minusDays(60);

        Sale overdue = sale(phone, shop, received, LocalDate.now().minusDays(31), 0);
        Sale recent = sale(phone, shop, received, LocalDate.now().minusDays(30), 0);
        Sale ending = sale(phone, shop, received, LocalDate.now().minusDays(10), 15);
        Sale later = sale(phone, shop, received, LocalDate.now().minusDays(10), 60);
        Sale expired = sale(phone, shop, received, LocalDate.now().minusDays(20), 5);

        Alerts result = alerts.current("EUR");

        assertThat(result.overdueToYou()).extracting(ReportPosition.Row::reference)
                .contains(overdue.publicId()).doesNotContain(recent.publicId());
        assertThat(result.warrantiesEnding()).extracting(Alerts.WarrantyEnding::saleId)
                .contains(ending.publicId()).doesNotContain(later.publicId(), expired.publicId());
        Alerts.WarrantyEnding warranty = result.warrantiesEnding().stream()
                .filter(w -> w.saleId().equals(ending.publicId())).findFirst().orElseThrow();
        assertThat(warranty.daysLeft()).isEqualTo(5);
        assertThat(warranty.sku()).isEqualTo("AL-PHONE");

        // Returned goods have no warranty left to watch.
        sales.returnGoods(ending.publicId(), 1, 1);
        assertThat(alerts.current("EUR").warrantiesEnding()).extracting(Alerts.WarrantyEnding::saleId)
                .doesNotContain(ending.publicId());
    }

    private Sale sale(Product product, Location shop, LocalDate received, LocalDate day, int warrantyDays) {
        var unit = stock.receiveUnit(product.id(), shop.id(), Money.of("100", "EUR"), received, Map.of());
        return sales.createSale(null, shop.id(), day, "EUR", null,
                List.of(new NewSaleLine(unit.publicId(), null, null, "150", warrantyDays, null)));
    }
}
