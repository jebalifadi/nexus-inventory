package com.nexus.core.alert;

import com.nexus.core.report.MissingRate;
import com.nexus.core.report.ReportPosition;
import java.time.LocalDate;
import java.util.List;

/**
 * What needs the owner's attention today, using the limits from the business settings.
 *
 * @param lowStock         products at or below the limit, fewest pieces first
 * @param overdueToYou     money customers owe for longer than the reminder, oldest first
 * @param overdueYouOwe    money owed to suppliers for longer than the reminder, oldest first
 * @param warrantiesEnding warranties ending soon, the first to end first
 */
public record Alerts(String currency, int lowStockLimit, int paymentReminderDays, int warrantyAlertDays,
                     List<LowStock> lowStock, List<ReportPosition.Row> overdueToYou,
                     List<ReportPosition.Row> overdueYouOwe, List<WarrantyEnding> warrantiesEnding,
                     List<MissingRate> missingRates) {

    public Alerts {
        lowStock = List.copyOf(lowStock);
        overdueToYou = List.copyOf(overdueToYou);
        overdueYouOwe = List.copyOf(overdueYouOwe);
        warrantiesEnding = List.copyOf(warrantiesEnding);
        missingRates = List.copyOf(missingRates);
    }

    public int total() {
        return lowStock.size() + overdueToYou.size() + overdueYouOwe.size() + warrantiesEnding.size();
    }

    /**
     * @param inStock  pieces available now
     * @param onTheWay pieces bought or shipped that have not arrived
     */
    public record LowStock(long productId, String sku, String name, int inStock, int onTheWay) {
    }

    /** @param unitId the piece under warranty, when it is tracked on its own */
    public record WarrantyEnding(String saleId, String customerName, long productId, String sku, String name,
                                 String unitId, LocalDate endDate, long daysLeft) {
    }
}
