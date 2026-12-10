import { useEffect, useState } from 'react'
import * as api from './api'

/** The sidebar is on every page, so the count is reused for a minute rather than fetched on each click. */
const REUSE_FOR_MS = 60_000
let cached: { currency: string; at: number; total: Promise<number> } | null = null

function alertTotal(currency: string): Promise<number> {
  if (!cached || cached.currency !== currency || Date.now() - cached.at > REUSE_FOR_MS) {
    cached = { currency, at: Date.now(), total: api.fetchAlerts(currency).then((a) => a.total) }
    cached.total.catch(() => {
      cached = null
    })
  }
  return cached.total
}

/** How many things need attention; 0 until known or if it cannot be loaded. */
export function useAlertCount(currency: string): number {
  const [count, setCount] = useState(0)
  useEffect(() => {
    let alive = true
    alertTotal(currency)
      .then((total) => {
        if (alive) setCount(total)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [currency])
  return count
}
