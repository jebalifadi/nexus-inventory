package com.nexus.core.report;

import com.nexus.core.report.ReportPosition.OpenBalances;
import com.nexus.core.report.ReportPosition.Row;
import com.nexus.core.web.MoneyJson;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** REST API for the business figures shown on the dashboard. */
@RestController
@RequestMapping("/api/v1/reports")
class ReportController {

    record SummaryView(String currency, boolean hasActivity, MoneyJson boughtFor, MoneyJson shipping,
                       MoneyJson invested, MoneyJson revenue, MoneyJson expenses, MoneyJson losses, MoneyJson costs,
                       MoneyJson grossProfit, MoneyJson profit, BigDecimal marginPercent, int salesCount, int unknownProfitCount,
                       List<MissingRate> missingRates) {

        static SummaryView of(ReportSummary s) {
            return new SummaryView(s.currency(), s.hasActivity(), MoneyJson.of(s.boughtFor()),
                    MoneyJson.of(s.shipping()), MoneyJson.of(s.invested()), MoneyJson.of(s.revenue()),
                    MoneyJson.of(s.expenses()), MoneyJson.of(s.losses()), MoneyJson.of(s.costs()),
                    MoneyJson.of(s.grossProfit()), MoneyJson.of(s.profit()), s.marginPercent(), s.salesCount(), s.unknownProfitCount(),
                    s.missingRates());
        }
    }

    record RowView(String reference, String counterparty, LocalDate date, long daysOpen, MoneyJson balance,
                   MoneyJson converted, boolean overdue) {

        static RowView of(Row r) {
            return new RowView(r.reference(), r.counterparty(), r.date(), r.daysOpen(), MoneyJson.of(r.balance()),
                    MoneyJson.of(r.converted()), r.overdue());
        }
    }

    record OpenBalancesView(MoneyJson total, List<RowView> rows) {

        static OpenBalancesView of(OpenBalances b) {
            return new OpenBalancesView(MoneyJson.of(b.total()), b.rows().stream().map(RowView::of).toList());
        }
    }

    record PositionView(String currency, MoneyJson stockValue, OpenBalancesView owedToYou, OpenBalancesView youOwe,
                        List<MissingRate> missingRates) {
    }

    record BucketView(LocalDate start, MoneyJson revenue, MoneyJson grossProfit, MoneyJson netProfit, MoneyJson expenses,
                      BigDecimal marginPercent, int salesCount, int unknownProfitCount) {
    }

    record TrendView(String currency, Trend.Grouping groupBy, List<BucketView> buckets, List<MissingRate> missingRates) {
    }

    record KpisView(MoneyJson revenue, MoneyJson grossProfit, MoneyJson netProfit, BigDecimal marginPercent, int itemsSold,
                    BigDecimal averageDaysToSell, int unknownProfitCount) {

        static KpisView of(AnalyticsReport.Kpis k) {
            return k == null ? null
                    : new KpisView(MoneyJson.of(k.revenue()), MoneyJson.of(k.grossProfit()), MoneyJson.of(k.netProfit()),
                            k.marginPercent(), k.itemsSold(), k.averageDaysToSell(), k.unknownProfitCount());
        }
    }

    record BreakdownView(String key, String name, String sku, int sold, MoneyJson revenue, MoneyJson cost, MoneyJson profit,
                         BigDecimal marginPercent, boolean unknownProfit) {

        static BreakdownView of(AnalyticsReport.Row r) {
            return new BreakdownView(r.key(), r.name(), r.sku(), r.sold(), MoneyJson.of(r.revenue()), MoneyJson.of(r.cost()),
                    MoneyJson.of(r.profit()), r.marginPercent(), r.unknownProfit());
        }
    }

    record LocationStockView(long locationId, String name, int pieces, MoneyJson value) {
    }

    record SlowRowView(long productId, String sku, String name, int quantity, LocalDate oldest, long daysInStock,
                       MoneyJson value) {
    }

    record SlowStockView(int days, List<SlowRowView> products) {
    }

    record AnalyticsView(String currency, KpisView kpis, KpisView previous,
                         Map<AnalyticsReport.Dimension, List<BreakdownView>> breakdowns,
                         List<AnalyticsReport.SupplierQuality> supplierQuality, List<LocationStockView> stockByLocation,
                         SlowStockView slowStock, List<MissingRate> missingRates) {
    }

    record SaleEntryView(String saleId, LocalDate date, String customerName, String productName, String sku, int quantity,
                         MoneyJson revenue, MoneyJson cost, MoneyJson profit) {
    }

    private final ReportService reports;
    private final AnalyticsService analytics;

    ReportController(ReportService reports, AnalyticsService analytics) {
        this.reports = reports;
        this.analytics = analytics;
    }

    /** Everything in {@code currency}. Leave out {@code from} or {@code to} for no limit on that side. */
    @GetMapping("/summary")
    SummaryView summary(
            @RequestParam(name = "currency") String currency,
            @RequestParam(name = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(name = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return SummaryView.of(reports.summarize(from, to, currency));
    }

    /** Revenue, profit and expenses over time, in {@code currency}. */
    @GetMapping("/trend")
    TrendView trend(
            @RequestParam(name = "currency") String currency,
            @RequestParam(name = "groupBy", defaultValue = "MONTH") Trend.Grouping groupBy,
            @RequestParam(name = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(name = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        Trend t = reports.trend(from, to, groupBy, currency);
        return new TrendView(t.currency(), t.groupBy(), t.buckets().stream()
                .map(b -> new BucketView(b.start(), MoneyJson.of(b.revenue()), MoneyJson.of(b.grossProfit()),
                        MoneyJson.of(b.netProfit()), MoneyJson.of(b.expenses()), b.marginPercent(), b.salesCount(),
                        b.unknownProfitCount()))
                .toList(), t.missingRates());
    }

    /** Everything on the analytics page for a period, optionally with a period to compare with. */
    @GetMapping("/analytics")
    AnalyticsView analytics(
            @RequestParam(name = "currency") String currency,
            @RequestParam(name = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(name = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(name = "compareFrom", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate compareFrom,
            @RequestParam(name = "compareTo", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate compareTo) {
        AnalyticsReport a = analytics.report(from, to, compareFrom, compareTo, currency);
        Map<AnalyticsReport.Dimension, List<BreakdownView>> breakdowns = new EnumMap<>(AnalyticsReport.Dimension.class);
        a.breakdowns().forEach((dimension, rows) -> breakdowns.put(dimension, rows.stream().map(BreakdownView::of).toList()));
        return new AnalyticsView(a.currency(), KpisView.of(a.kpis()), KpisView.of(a.previous()), breakdowns, a.supplierQuality(),
                a.stockByLocation().stream()
                        .map(s -> new LocationStockView(s.locationId(), s.name(), s.pieces(), MoneyJson.of(s.value())))
                        .toList(),
                new SlowStockView(a.slowStock().days(), a.slowStock().products().stream()
                        .map(r -> new SlowRowView(r.productId(), r.sku(), r.name(), r.quantity(), r.oldest(), r.daysInStock(),
                                MoneyJson.of(r.value())))
                        .toList()),
                a.missingRates());
    }

    /** The sale lines behind one row of a breakdown. */
    @GetMapping("/analytics/sales")
    List<SaleEntryView> analyticsSales(
            @RequestParam(name = "currency") String currency,
            @RequestParam(name = "dimension") AnalyticsReport.Dimension dimension,
            @RequestParam(name = "key") String key,
            @RequestParam(name = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(name = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return analytics.salesOf(dimension, key, from, to, currency).stream()
                .map(e -> new SaleEntryView(e.saleId(), e.date(), e.customerName(), e.productName(), e.sku(), e.quantity(),
                        MoneyJson.of(e.revenue()), MoneyJson.of(e.cost()), MoneyJson.of(e.profit())))
                .toList();
    }

    /** Stock value and open balances today, in {@code currency}. */
    @GetMapping("/position")
    PositionView position(@RequestParam(name = "currency") String currency) {
        ReportPosition p = reports.position(currency);
        return new PositionView(p.currency(), MoneyJson.of(p.stockValue()), OpenBalancesView.of(p.owedToYou()),
                OpenBalancesView.of(p.youOwe()), p.missingRates());
    }
}
