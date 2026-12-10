package com.nexus.core.alert;

import com.nexus.core.report.MissingRate;
import com.nexus.core.report.ReportPosition;
import com.nexus.core.web.MoneyJson;
import java.time.LocalDate;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** REST API for what needs the owner's attention today. */
@RestController
@RequestMapping("/api/v1/alerts")
class AlertController {

    record BalanceView(String reference, String counterparty, LocalDate date, long daysOpen, MoneyJson balance,
                       MoneyJson converted) {

        static BalanceView of(ReportPosition.Row r) {
            return new BalanceView(r.reference(), r.counterparty(), r.date(), r.daysOpen(), MoneyJson.of(r.balance()),
                    MoneyJson.of(r.converted()));
        }
    }

    record AlertsView(String currency, int lowStockLimit, int paymentReminderDays, int warrantyAlertDays, int total,
                      List<Alerts.LowStock> lowStock, List<BalanceView> overdueToYou, List<BalanceView> overdueYouOwe,
                      List<Alerts.WarrantyEnding> warrantiesEnding, List<MissingRate> missingRates) {
    }

    private final AlertService alerts;

    AlertController(AlertService alerts) {
        this.alerts = alerts;
    }

    @GetMapping
    AlertsView current(@RequestParam(name = "currency") String currency) {
        Alerts a = alerts.current(currency);
        return new AlertsView(a.currency(), a.lowStockLimit(), a.paymentReminderDays(), a.warrantyAlertDays(), a.total(),
                a.lowStock(), a.overdueToYou().stream().map(BalanceView::of).toList(),
                a.overdueYouOwe().stream().map(BalanceView::of).toList(), a.warrantiesEnding(), a.missingRates());
    }
}
