package com.nexus.core.report;

import com.nexus.core.money.Money;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** Revenue, profit and expenses over time. Starts at the first period with a sale. */
public record Trend(String currency, Grouping groupBy, List<Bucket> buckets, List<MissingRate> missingRates) {

    public enum Grouping { DAY, WEEK, MONTH }

    public Trend {
        buckets = List.copyOf(buckets);
        missingRates = List.copyOf(missingRates);
    }

    /**
     * @param start          first day of the day, week or month
     * @param grossProfit    sales minus the cost of the goods
     * @param netProfit      after all expenses, the same figure as the dashboard's profit
     * @param marginPercent  gross profit as a percentage of revenue; null without revenue
     */
    public record Bucket(LocalDate start, Money revenue, Money grossProfit, Money netProfit, Money expenses,
                         BigDecimal marginPercent, int salesCount, int unknownProfitCount) {
    }
}
