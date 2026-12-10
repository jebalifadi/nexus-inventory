import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import * as api from '../api'
import { formatDate, formatMoney, formatNumber } from '../catalog'
import { Layout } from '../components/Layout'
import { useI18n, useT } from '../i18n/context'

function Panel({ title, note, count, children }: { title: string; note: string; count: number; children: ReactNode }) {
  if (count === 0) return null
  return (
    <section className="card table-card">
      <div className="card-head">
        <div className="stack tight">
          <h2 className="h-sm">{title} <span className="badge">{count}</span></h2>
          <span className="muted small">{note}</span>
        </div>
      </div>
      <div className="table-wrap">{children}</div>
    </section>
  )
}

function Balances({ rows, link }: { rows: api.AlertBalance[]; link: string }) {
  const t = useT()
  return (
    <table className="compact">
      <tbody>
        {rows.map((r) => (
          <tr key={r.reference}>
            <td>
              <Link className="name-link" to={link}>{r.counterparty ?? t('common.walkIn')}</Link>
              <div className="muted small">
                <span className="sku">{r.reference}</span> · {formatDate(r.date)} · <span className="warning-text">{t('dash.days', { n: r.daysOpen })}</span>
              </div>
            </td>
            <td className="num strong">
              {formatMoney(r.converted ?? r.balance)}
              {r.converted && r.converted.currency !== r.balance.currency && (
                <div className="muted small">{formatMoney(r.balance)}</div>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function AlertsPage() {
  const t = useT()
  const currency = useI18n().preferences.currency || 'EUR'
  const [alerts, setAlerts] = useState<api.Alerts | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    api
      .fetchAlerts(currency)
      .then((loaded) => {
        if (!alive) return
        setAlerts(loaded)
        setError(null)
      })
      .catch((e: Error) => {
        if (alive) setError(e.message)
      })
    return () => {
      alive = false
    }
  }, [currency])

  return (
    <Layout>
      <div className="page-head">
        <h1>{t('alerts.title')}</h1>
        <Link className="small" to="/settings">{t('alerts.changeLimits')}</Link>
      </div>

      {error && <div className="card error-box" role="alert"><p>{error}</p></div>}
      {!alerts && !error && <p className="muted">{t('common.loading')}</p>}

      {alerts && alerts.total === 0 && (
        <div className="card empty">
          <strong>{t('alerts.noneTitle')}</strong>
          <span className="muted">{t('alerts.noneText')}</span>
        </div>
      )}

      {alerts && alerts.total > 0 && (
        <div className="stack">
          {alerts.missingRates.length > 0 && (
            <div className="card section" role="status">
              <span className="warning-text">{t('dash.ratesMissing', { currency })}</span>
              {alerts.missingRates.map((rate) => (
                <Link key={rate.from} className="small" to="/exchange-rates">
                  {t('dash.rateNeeded', { from: rate.from, to: rate.to, date: formatDate(rate.neededBy) })}
                </Link>
              ))}
            </div>
          )}
          <div className="summary-grid">
            <Panel title={t('alerts.lowStock')} note={t('alerts.lowStockNote', { n: alerts.lowStockLimit })} count={alerts.lowStock.length}>
              <table className="compact">
                <thead>
                  <tr>
                    <th>{t('ana.product')}</th>
                    <th className="num">{t('alerts.inStock')}</th>
                    <th className="num">{t('alerts.onTheWay')}</th>
                  </tr>
                </thead>
                <tbody>
                  {alerts.lowStock.map((p) => (
                    <tr key={p.productId}>
                      <td>
                        <Link className="name-link" to={`/products/${p.productId}`}>{p.name ?? p.sku}</Link>
                        {p.sku !== p.name && <div className="muted small sku">{p.sku}</div>}
                      </td>
                      <td className={`num strong${p.inStock === 0 ? ' warning-text' : ''}`}>{formatNumber(p.inStock)}</td>
                      <td className="num">{formatNumber(p.onTheWay)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>

            <Panel title={t('alerts.overdueToYou')} note={t('alerts.overdueNote', { n: alerts.paymentReminderDays })} count={alerts.overdueToYou.length}>
              <Balances rows={alerts.overdueToYou} link="/sales" />
            </Panel>

            <Panel title={t('alerts.overdueYouOwe')} note={t('alerts.overdueNote', { n: alerts.paymentReminderDays })} count={alerts.overdueYouOwe.length}>
              <Balances rows={alerts.overdueYouOwe} link="/purchases" />
            </Panel>

            <Panel title={t('alerts.warranties')} note={t('alerts.warrantiesNote', { n: alerts.warrantyAlertDays })} count={alerts.warrantiesEnding.length}>
              <table className="compact">
                <tbody>
                  {alerts.warrantiesEnding.map((w) => (
                    <tr key={`${w.saleId}-${w.productId}-${w.unitId ?? ''}`}>
                      <td>
                        <Link className="name-link" to="/warranty">{w.name ?? w.sku ?? `#${w.productId}`}</Link>
                        <div className="muted small">
                          {w.customerName ?? t('common.walkIn')} · <span className="sku">{w.saleId}</span>
                          {w.unitId && <> · <span className="sku">{w.unitId}</span></>}
                        </div>
                      </td>
                      <td className="num">
                        <span className="strong warning-text nowrap">{t('alerts.daysLeft', { n: w.daysLeft })}</span>
                        <div className="muted small nowrap">{formatDate(w.endDate)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          </div>
        </div>
      )}
    </Layout>
  )
}
