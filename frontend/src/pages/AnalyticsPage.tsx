import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import * as api from '../api'
import { formatDate, formatMoney, formatNumber, formatSigned, profitClass } from '../catalog'
import { Change, Delta } from '../components/Delta'
import { Dialog } from '../components/Dialog'
import { Layout } from '../components/Layout'
import { PeriodPicker } from '../components/PeriodPicker'
import { TrendChart } from '../components/TrendChart'
import { useI18n, useT } from '../i18n/context'
import type { MessageKey } from '../i18n/en'
import { presetRange, previousRange, todayIso, type Period, type Range } from '../period'

const PAGE = 'analytics'
const startPeriod = (): Period => ({ ...presetRange('last6m'), preset: 'last6m', compare: false })

// --- Layout: which cards show, in what order and how wide; saved per person on the server ---

type CardId = 'kpis' | 'trend' | 'breakdown' | 'suppliers' | 'locations' | 'slow'
const DEFAULT_CARDS: api.LayoutCard[] = [
  { id: 'kpis', visible: true, size: 'WIDE' },
  { id: 'trend', visible: true, size: 'WIDE' },
  { id: 'breakdown', visible: true, size: 'WIDE' },
  { id: 'suppliers', visible: true, size: 'SMALL' },
  { id: 'locations', visible: true, size: 'SMALL' },
  { id: 'slow', visible: true, size: 'WIDE' },
]
const CARD_TITLE: Record<CardId, MessageKey> = {
  kpis: 'ana.title',
  trend: 'ana.trend',
  breakdown: 'ana.salesBy',
  suppliers: 'ana.supplierQuality',
  locations: 'ana.stockByLocation',
  slow: 'ana.slowStock',
}

/** The saved order first, leaving out cards that no longer exist; then any new card, so it is never lost. */
function mergeLayout(saved: api.LayoutCard[]): api.LayoutCard[] {
  const known = saved.filter((c) => DEFAULT_CARDS.some((d) => d.id === c.id))
  return [...known, ...DEFAULT_CARDS.filter((d) => !known.some((c) => c.id === d.id))]
}

function useLayout() {
  const [cards, setCards] = useState<api.LayoutCard[]>(DEFAULT_CARDS)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    api
      .fetchLayout(PAGE)
      .then((layout) => alive && setCards(mergeLayout(layout.cards)))
      .catch(() => {}) // without a saved layout the default does fine
    return () => {
      alive = false
    }
  }, [])

  // Shown at once; saved in the background. A failed save keeps the change on screen and says so.
  function change(next: api.LayoutCard[]) {
    setCards(next)
    api.saveLayout(PAGE, next).then(() => setError(null), (e: Error) => setError(e.message))
  }

  function move(id: string, by: -1 | 1) {
    const from = cards.findIndex((c) => c.id === id)
    const to = from + by
    if (to < 0 || to >= cards.length) return
    const next = [...cards]
    ;[next[from], next[to]] = [next[to], next[from]]
    change(next)
  }

  const update = (id: string, patch: Partial<api.LayoutCard>) => change(cards.map((c) => (c.id === id ? { ...c, ...patch } : c)))

  async function reset() {
    try {
      await api.resetLayout(PAGE)
      const layout = await api.fetchLayout(PAGE)
      setCards(mergeLayout(layout.cards))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return { cards, error, move, update, reset }
}

// --- Data ---

function useLoad<T>(load: () => Promise<T>, key: string): { data: T | null; error: string | null } {
  const [state, setState] = useState<{ data: T | null; error: string | null; key: string | null }>({ data: null, error: null, key: null })
  useEffect(() => {
    let alive = true
    load().then(
      (data) => alive && setState({ data, error: null, key }),
      (e: Error) => alive && setState({ data: null, error: e.message, key }),
    )
    return () => {
      alive = false
    }
    // `key` stands for everything `load` depends on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  // Figures of another period would mislead while the new ones load.
  return state.key === key ? state : { data: null, error: null }
}

function missingRates(...lists: (api.MissingRate[] | undefined)[]): api.MissingRate[] {
  const earliest = new Map<string, api.MissingRate>()
  for (const rate of lists.flatMap((l) => l ?? [])) {
    const seen = earliest.get(rate.from)
    if (!seen || rate.neededBy < seen.neededBy) earliest.set(rate.from, rate)
  }
  return [...earliest.values()]
}

const formatPercent = (n: number | null) => (n === null ? '—' : `${formatNumber(Math.round(n * 10) / 10)}%`)

// --- Page ---

export function AnalyticsPage() {
  const t = useT()
  const currency = useI18n().preferences.currency || 'EUR'
  const [chosen, setChosen] = useState<Period>(startPeriod)
  const [groupBy, setGroupBy] = useState<api.TrendGrouping>('MONTH')
  const [editing, setEditing] = useState(false)
  const layout = useLayout()

  const period: Period = chosen.preset ? { ...chosen, ...presetRange(chosen.preset, todayIso()) } : chosen
  const range: Range = { from: period.from, to: period.to }
  const comparison = period.compare ? previousRange(period) : null
  const key = JSON.stringify([range, comparison, currency])

  const report = useLoad(() => api.fetchAnalytics(range, comparison, currency), key)
  // Loaded on its own: a range too long to show by day is refused, and that should not empty the whole page.
  const trend = useLoad(() => api.fetchTrend(range, groupBy, currency), JSON.stringify([range, groupBy, currency]))
  const data = report.data
  const missing = missingRates(data?.missingRates, trend.data?.missingRates)

  function body(id: CardId): ReactNode {
    if (!data) return null
    switch (id) {
      case 'kpis':
        return <Kpis now={data.kpis} before={data.previous} />
      case 'trend':
        return <TrendCard trend={trend} groupBy={groupBy} onGroupBy={setGroupBy} />
      case 'breakdown':
        return <Breakdown report={data} range={range} currency={currency} />
      case 'suppliers':
        return <Suppliers rows={data.supplierQuality} />
      case 'locations':
        return <Locations rows={data.stockByLocation} />
      case 'slow':
        return <SlowStock slow={data.slowStock} />
    }
  }

  const hidden = layout.cards.filter((c) => !c.visible)

  return (
    <Layout>
      <div className="page-head">
        <h1>{t('ana.title')}</h1>
        <div className="head-tools">
          <PeriodPicker value={period} onChange={setChosen} />
          <Link className="small" to="/settings">{t('dash.currency')}: {currency}</Link>
          <button type="button" className={editing ? undefined : 'secondary'} aria-pressed={editing} onClick={() => setEditing((e) => !e)}>
            {editing ? t('ana.done') : t('ana.customize')}
          </button>
        </div>
      </div>

      {editing && (
        <div className="edit-bar">
          <span>{t('ana.customizeHelp')}</span>
          <button type="button" className="secondary small-btn" onClick={layout.reset}>{t('ana.resetLayout')}</button>
        </div>
      )}
      {editing && hidden.length > 0 && (
        <div className="card section chips" aria-label={t('ana.hiddenCards')}>
          <span className="muted">{t('ana.hiddenCards')}:</span>
          {hidden.map((c) => (
            <button key={c.id} type="button" className="secondary small-btn" onClick={() => layout.update(c.id, { visible: true })}>
              {t('ana.show')}: {t(CARD_TITLE[c.id as CardId])}
            </button>
          ))}
        </div>
      )}
      {layout.error && <div className="card error-box" role="alert"><p>{t('ana.layoutFailed', { error: layout.error })}</p></div>}

      {report.error && <div className="card error-box" role="alert"><p>{report.error}</p></div>}
      {!data && !report.error && <p className="muted">{t('common.loading')}</p>}

      {data && (
        <div className="stack">
          {missing.length > 0 && (
            <div className="card section" role="status">
              <span className="warning-text">{t('dash.ratesMissing', { currency })}</span>
              {missing.map((rate) => (
                <Link key={rate.from} className="small" to="/exchange-rates">
                  {t('dash.rateNeeded', { from: rate.from, to: rate.to, date: formatDate(rate.neededBy) })}
                </Link>
              ))}
            </div>
          )}

          <div className="ana-grid">
            {layout.cards
              .filter((c) => c.visible)
              .map((c, i, shown) => {
                const id = c.id as CardId
                const title = t(CARD_TITLE[id])
                return (
                  <section key={id} className={`card section${c.size === 'WIDE' ? ' wide' : ''}${editing ? ' editing' : ''}`} aria-label={title}>
                    {editing && (
                      <div className="card-tools" role="group" aria-label={title}>
                        <strong className="small" style={{ marginInlineEnd: 'auto' }}>{title}</strong>
                        <button type="button" className="secondary" disabled={i === 0} onClick={() => layout.move(id, -1)}>↑ {t('ana.moveUp')}</button>
                        <button type="button" className="secondary" disabled={i === shown.length - 1} onClick={() => layout.move(id, 1)}>↓ {t('ana.moveDown')}</button>
                        <button type="button" className="secondary" onClick={() => layout.update(id, { size: c.size === 'WIDE' ? 'SMALL' : 'WIDE' })}>
                          {c.size === 'WIDE' ? t('ana.makeNarrow') : t('ana.makeWide')}
                        </button>
                        <button type="button" className="secondary" onClick={() => layout.update(id, { visible: false })}>{t('ana.hide')}</button>
                      </div>
                    )}
                    {body(id)}
                  </section>
                )
              })}
          </div>
        </div>
      )}
    </Layout>
  )
}

// --- Cards ---

function Kpis({ now, before }: { now: api.AnalyticsKpis; before: api.AnalyticsKpis | null }) {
  const t = useT()
  const days = (n: number | null) => (n === null ? '—' : t('ana.daysValue', { n: formatNumber(Math.round(n)) }))
  return (
    <div className="kpi-grid">
      <Kpi label={t('dash.revenue')} value={formatMoney(now.revenue)}>
        {before && <Delta now={now.revenue} before={before.revenue} tone="up-good" />}
      </Kpi>
      <Kpi label={t('ana.grossProfit')} value={formatSigned(now.grossProfit)} className={profitClass(now.grossProfit)}>
        {before && <Delta now={now.grossProfit} before={before.grossProfit} tone="up-good" />}
      </Kpi>
      <Kpi label={t('ana.netProfit')} value={formatSigned(now.netProfit)} className={profitClass(now.netProfit)}>
        {before && <Delta now={now.netProfit} before={before.netProfit} tone="up-good" />}
      </Kpi>
      <Kpi label={t('ana.margin')} value={formatPercent(now.marginPercent)}>
        {before && now.marginPercent !== null && before.marginPercent !== null && (
          <Change now={now.marginPercent} before={before.marginPercent} tone="up-good" mode="points" previous={formatPercent(before.marginPercent)} />
        )}
      </Kpi>
      <Kpi label={t('ana.itemsSold')} value={formatNumber(now.itemsSold)}>
        {before && <Change now={now.itemsSold} before={before.itemsSold} tone="up-good" previous={formatNumber(before.itemsSold)} />}
      </Kpi>
      <Kpi label={t('ana.daysToSell')} value={days(now.averageDaysToSell)}>
        {before && now.averageDaysToSell !== null && before.averageDaysToSell !== null && (
          <Change now={now.averageDaysToSell} before={before.averageDaysToSell} tone="up-bad" previous={days(before.averageDaysToSell)} />
        )}
      </Kpi>
    </div>
  )
}

function Kpi({ label, value, className, children }: { label: string; value: string; className?: string; children?: ReactNode }) {
  return (
    <div className="kpi">
      <span className="eyebrow">{label}</span>
      <span className={`value ${className ?? ''}`}>{value}</span>
      {children}
    </div>
  )
}

type TrendProps = { trend: { data: api.Trend | null; error: string | null }; groupBy: api.TrendGrouping; onGroupBy: (g: api.TrendGrouping) => void }

function TrendCard({ trend, groupBy, onGroupBy }: TrendProps) {
  const t = useT()
  const groups: [api.TrendGrouping, MessageKey][] = [['DAY', 'ana.day'], ['WEEK', 'ana.week'], ['MONTH', 'ana.monthly']]
  const buckets = trend.data?.buckets ?? []
  const hasSales = buckets.some((b) => b.salesCount > 0 || Number(b.netProfit.amount) !== 0)
  return (
    <>
      <div className="section-head">
        <h2 className="h-sm">{t('ana.trend')}</h2>
        <div className="segmented" role="group" aria-label={t('ana.period')}>
          {groups.map(([g, label]) => (
            <button key={g} type="button" aria-pressed={groupBy === g} onClick={() => onGroupBy(g)}>{t(label)}</button>
          ))}
        </div>
      </div>
      {trend.error ? (
        <p className="warning-text">{trend.error}</p>
      ) : !trend.data ? (
        <p className="muted">{t('common.loading')}</p>
      ) : hasSales ? (
        <TrendChart buckets={buckets} groupBy={trend.data.groupBy} />
      ) : (
        <p className="muted">{t('ana.noSales')}</p>
      )}
    </>
  )
}

const DIMENSION_LABEL: Record<api.Dimension, MessageKey> = {
  PRODUCT: 'ana.dim.PRODUCT',
  CATEGORY: 'ana.dim.CATEGORY',
  LOCATION: 'ana.dim.LOCATION',
  CUSTOMER: 'ana.dim.CUSTOMER',
  SUPPLIER: 'ana.dim.SUPPLIER',
}

function Breakdown({ report, range, currency }: { report: api.AnalyticsReport; range: Range; currency: string }) {
  const t = useT()
  const [dimension, setDimension] = useState<api.Dimension>('PRODUCT')
  const [open, setOpen] = useState<api.BreakdownRow | null>(null)
  const rows = report.breakdowns[dimension] ?? []
  const name = (r: api.BreakdownRow) => r.name ?? r.sku ?? t('ana.none')
  return (
    <>
      <div className="section-head">
        <div className="stack tight">
          <h2 className="h-sm">{t('ana.salesBy')}</h2>
          <span className="muted small">{t('ana.breakdownNote')}</span>
        </div>
        <div className="segmented" role="group" aria-label={t('ana.salesBy')}>
          {api.DIMENSIONS.map((d) => (
            <button key={d} type="button" aria-pressed={dimension === d} onClick={() => setDimension(d)}>{t(DIMENSION_LABEL[d])}</button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="muted">{t('ana.noSales')}</p>
      ) : (
        <div className="table-wrap">
          <table className="compact">
            <thead>
              <tr>
                <th>{t(DIMENSION_LABEL[dimension])}</th>
                <th className="num">{t('ana.sold')}</th>
                <th className="num">{t('dash.revenue')}</th>
                <th className="num">{t('ana.cost')}</th>
                <th className="num">{t('ana.grossProfit')}</th>
                <th className="num">{t('ana.margin')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>
                    <button type="button" className="row-button" onClick={() => setOpen(r)}>{name(r)}</button>
                    {r.sku && r.sku !== r.name && <div className="muted small sku">{r.sku}</div>}
                  </td>
                  <td className="num strong">{formatNumber(r.sold)}</td>
                  <td className="num">{formatMoney(r.revenue)}</td>
                  <td className="num muted">{formatMoney(r.cost)}</td>
                  <td className="num strong">
                    <span className={profitClass(r.profit)}>{formatSigned(r.profit)}</span>
                    {r.unknownProfit && (
                      <span className="warning-text" title={t('ana.unknownProfit')}>
                        {' *'}
                        <span className="sr-only">{t('ana.unknownProfit')}</span>
                      </span>
                    )}
                  </td>
                  <td className="num">{formatPercent(r.marginPercent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && (
        <SalesDialog dimension={dimension} row={open} title={t('ana.salesOf', { name: name(open) })} range={range} currency={currency} onClose={() => setOpen(null)} />
      )}
    </>
  )
}

type SalesDialogProps = { dimension: api.Dimension; row: api.BreakdownRow; title: string; range: Range; currency: string; onClose: () => void }

function SalesDialog({ dimension, row, title, range, currency, onClose }: SalesDialogProps) {
  const t = useT()
  const sales = useLoad(() => api.fetchAnalyticsSales(dimension, row.key, range, currency), JSON.stringify([dimension, row.key, range, currency]))
  return (
    <Dialog title={title} onClose={onClose} wide>
      {sales.error && <p className="error" role="alert">{sales.error}</p>}
      {!sales.data && !sales.error && <p className="muted">{t('common.loading')}</p>}
      {sales.data && (
        <div className="table-wrap">
          <table className="compact">
            <thead>
              <tr>
                <th>{t('ana.date')}</th>
                <th>{t('ana.customer')}</th>
                <th>{t('ana.dim.PRODUCT')}</th>
                <th className="num">{t('ana.quantity')}</th>
                <th className="num">{t('dash.revenue')}</th>
                <th className="num">{t('ana.grossProfit')}</th>
              </tr>
            </thead>
            <tbody>
              {sales.data.map((s, i) => (
                <tr key={`${s.saleId}-${i}`}>
                  <td>{formatDate(s.date)}</td>
                  <td>{s.customerName ?? '—'}</td>
                  <td>{s.productName ?? s.sku ?? '—'}</td>
                  <td className="num">{formatNumber(s.quantity)}</td>
                  <td className="num">{formatMoney(s.revenue)}</td>
                  <td className="num strong">
                    {s.profit ? <span className={profitClass(s.profit)}>{formatSigned(s.profit)}</span> : <span className="warning-text" title={t('ana.unknownProfit')}>?</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="actions">
        <button type="button" className="secondary" onClick={onClose}>{t('ana.close')}</button>
      </div>
    </Dialog>
  )
}

function Suppliers({ rows }: { rows: api.SupplierQuality[] }) {
  const t = useT()
  return (
    <>
      <div className="stack tight">
        <h2 className="h-sm">{t('ana.supplierQuality')}</h2>
        <span className="muted small">{t('ana.supplierNote')}</span>
      </div>
      {rows.length === 0 ? (
        <p className="muted">{t('ana.noSales')}</p>
      ) : (
        <div className="table-wrap">
          <table className="compact">
            <thead>
              <tr>
                <th>{t('ana.supplier')}</th>
                <th className="num">{t('ana.sold')}</th>
                <th className="num">{t('ana.issues')}</th>
                <th className="num">{t('ana.rate')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>{r.name ?? t('ana.none')}</td>
                  <td className="num">{formatNumber(r.sold)}</td>
                  <td className="num">{formatNumber(r.returned + r.warrantyClaims)}</td>
                  <td className={`num strong ${r.ratePercent !== null && r.ratePercent > 5 ? 'warning-text' : ''}`}>{formatPercent(r.ratePercent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

function Locations({ rows }: { rows: api.LocationStock[] }) {
  const t = useT()
  return (
    <>
      <div className="stack tight">
        <h2 className="h-sm">{t('ana.stockByLocation')}</h2>
        <span className="muted small">{t('ana.stockNote')}</span>
      </div>
      {rows.length === 0 ? (
        <p className="muted">{t('ana.noStock')}</p>
      ) : (
        <div className="table-wrap">
          <table className="compact">
            <thead>
              <tr>
                <th>{t('ana.location')}</th>
                <th className="num">{t('ana.pieces')}</th>
                <th className="num">{t('ana.value')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.locationId}>
                  <td>{r.name}</td>
                  <td className="num">{formatNumber(r.pieces)}</td>
                  <td className="num strong">{formatMoney(r.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

function SlowStock({ slow }: { slow: api.AnalyticsReport['slowStock'] }) {
  const t = useT()
  return (
    <>
      <div className="stack tight">
        <h2 className="h-sm">{t('ana.slowStock')}</h2>
        <span className="muted small">{t('ana.slowNote', { days: slow.days })}</span>
      </div>
      {slow.products.length === 0 ? (
        <p className="muted">{t('ana.noSlow')}</p>
      ) : (
        <div className="table-wrap">
          <table className="compact">
            <thead>
              <tr>
                <th>{t('ana.product')}</th>
                <th className="num">{t('ana.pieces')}</th>
                <th className="num">{t('ana.waiting')}</th>
                <th className="num">{t('ana.value')}</th>
              </tr>
            </thead>
            <tbody>
              {slow.products.map((p) => (
                <tr key={p.productId}>
                  <td>
                    <Link className="name-link" to={`/products/${p.productId}`}>{p.name ?? p.sku ?? `#${p.productId}`}</Link>
                    {p.sku && p.sku !== p.name && <div className="muted small sku">{p.sku}</div>}
                  </td>
                  <td className="num">{formatNumber(p.quantity)}</td>
                  <td className="num warning-text">{t('dash.days', { n: p.daysInStock })}</td>
                  <td className="num strong">{formatMoney(p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
