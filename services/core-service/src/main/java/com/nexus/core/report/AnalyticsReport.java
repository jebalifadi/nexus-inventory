package com.nexus.core.report;

import com.nexus.core.money.Money;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * Everything on the analytics page for one period.
 *
 * @param previous     the same figures for the period to compare with; null when there is none
 * @param breakdowns   sales grouped each way, highest profit first
 */
public record AnalyticsReport(String currency, Kpis kpis, Kpis previous, Map<Dimension, List<Row>> breakdowns,
                              List<SupplierQuality> supplierQuality, List<LocationStock> stockByLocation,
                              SlowStock slowStock, List<MissingRate> missingRates) {

    public enum Dimension { PRODUCT, CATEGORY, LOCATION, CUSTOMER, SUPPLIER }

    public AnalyticsReport {
        breakdowns = Map.copyOf(breakdowns);
        supplierQuality = List.copyOf(supplierQuality);
        stockByLocation = List.copyOf(stockByLocation);
        missingRates = List.copyOf(missingRates);
    }

    /**
     * @param grossProfit       sales minus the cost of the goods
     * @param netProfit         after all expenses, the same figure as the dashboard's profit
     * @param marginPercent     gross profit as a percentage of revenue; null without revenue
     * @param averageDaysToSell from arriving in stock to being sold, per piece; null without sales
     */
    public record Kpis(Money revenue, Money grossProfit, Money netProfit, BigDecimal marginPercent, int itemsSold,
                       BigDecimal averageDaysToSell, int unknownProfitCount) {
    }

    /**
     * @param key           identifies the row when asking for its sales; "none" for walk-ins and the like
     * @param name          null when there is no such thing, such as a walk-in customer
     * @param sku           products only
     * @param profit        gross: sales minus the cost of the goods
     * @param unknownProfit some of its sales are left out of cost and profit for lack of a rate
     */
    public record Row(String key, String name, String sku, int sold, Money revenue, Money cost, Money profit,
                      BigDecimal marginPercent, boolean unknownProfit) {
    }

    /** @param ratePercent problems per piece sold, as a percentage */
    public record SupplierQuality(String key, String name, int sold, int returned, int warrantyClaims,
                                  BigDecimal ratePercent) {
    }

    public record LocationStock(long locationId, String name, int pieces, Money value) {
    }

    /** One sale line behind a row; {@code cost} and {@code profit} are null when a rate is missing. */
    public record SaleEntry(String saleId, LocalDate date, String customerName, String productName, String sku,
                            int quantity, Money revenue, Money cost, Money profit) {
    }
}
