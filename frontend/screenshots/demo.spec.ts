import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

// Demo data for the README: a small food and grocery trader in Tunisia, six months of work.
// Run with scripts/screenshots.sh; it uses a throwaway database, never real data.

const OWNER = { username: 'owner', password: process.env.NEXUS_OWNER_PASSWORD ?? '' }
const OUT = '../docs/screenshots'
const day = (daysAgo: number) => {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  return d.toLocaleDateString('sv')
}

type Money = { amount: string; currency: string }
type Created = { id: number }
type Field = { key: string; label: string }

let token = ''

async function call<T>(request: APIRequestContext, path: string, data: unknown): Promise<T> {
  const response = await request.post(path, { data, headers: { Authorization: `Bearer ${token}` } })
  expect(response.ok(), `POST ${path}: ${await response.text()}`).toBeTruthy()
  return (await response.json()) as T
}

/** A product of a category whose fields are filled from `values`, matched by label. */
type Item = { sku: string; values: Record<string, string>; buy: number; sell: number; warranty: number }

const CATALOG: { name: string; fields: string[]; items: Item[] }[] = [
  {
    name: 'Olive oil & olives',
    fields: ['Product', 'Size'],
    items: [
      { sku: 'OIL-1L', values: { Product: 'Extra virgin olive oil', Size: '1 L' }, buy: 6.5, sell: 11, warranty: 0 },
      { sku: 'OIL-5L', values: { Product: 'Extra virgin olive oil', Size: '5 L' }, buy: 28, sell: 45, warranty: 0 },
      { sku: 'OLV-1KG', values: { Product: 'Green olives', Size: '1 kg' }, buy: 3.2, sell: 6.5, warranty: 0 },
    ],
  },
  {
    name: 'Coffee & tea',
    fields: ['Product', 'Size'],
    items: [
      { sku: 'COF-B1KG', values: { Product: 'Arabica coffee beans', Size: '1 kg' }, buy: 9, sell: 17, warranty: 0 },
      { sku: 'COF-G250', values: { Product: 'Ground coffee', Size: '250 g' }, buy: 2.6, sell: 5.5, warranty: 0 },
      { sku: 'TEA-G500', values: { Product: 'Green tea', Size: '500 g' }, buy: 3, sell: 6.5, warranty: 0 },
    ],
  },
  {
    name: 'Dates & dried fruit',
    fields: ['Product', 'Size'],
    items: [
      { sku: 'DAT-1KG', values: { Product: 'Deglet Nour dates', Size: '1 kg' }, buy: 3.5, sell: 7.5, warranty: 0 },
      { sku: 'ALM-500', values: { Product: 'Almonds', Size: '500 g' }, buy: 4.2, sell: 8, warranty: 0 },
      { sku: 'FIG-500', values: { Product: 'Dried figs', Size: '500 g' }, buy: 3, sell: 6.5, warranty: 0 },
    ],
  },
  {
    name: 'Spices & sauces',
    fields: ['Product', 'Size'],
    items: [
      { sku: 'HAR-380', values: { Product: 'Harissa', Size: '380 g' }, buy: 0.9, sell: 2.5, warranty: 0 },
      { sku: 'CUM-250', values: { Product: 'Ground cumin', Size: '250 g' }, buy: 1.6, sell: 4, warranty: 0 },
      { sku: 'SAF-1G', values: { Product: 'Saffron', Size: '1 g' }, buy: 3.5, sell: 9, warranty: 0 },
    ],
  },
]

// What arrives when: [days ago, supplier index, location index, sku, quantity]
// Suppliers: 0 olive oil mill, 1 date grower, 2 coffee importer, 3 spice trader. Locations: 0 Tunis, 1 Sousse.
const PURCHASES: [number, number, number, string, number][][] = [
  [[170, 0, 0, 'OIL-1L', 40], [170, 0, 0, 'OIL-5L', 45], [170, 0, 0, 'OLV-1KG', 60], [170, 0, 1, 'OIL-1L', 20], [170, 0, 1, 'OIL-5L', 15], [170, 0, 1, 'OLV-1KG', 20]],
  [[168, 1, 0, 'DAT-1KG', 40], [168, 1, 0, 'FIG-500', 40], [168, 1, 1, 'DAT-1KG', 20], [168, 1, 0, 'ALM-500', 25]],
  [[165, 2, 0, 'COF-B1KG', 40], [165, 2, 0, 'COF-G250', 80], [165, 2, 0, 'TEA-G500', 30], [165, 2, 1, 'COF-G250', 20]],
  [[160, 3, 0, 'HAR-380', 100], [160, 3, 0, 'CUM-250', 30], [160, 3, 0, 'SAF-1G', 30], [160, 3, 1, 'HAR-380', 25]],
  [[100, 0, 0, 'OIL-1L', 40], [100, 0, 0, 'OIL-5L', 45], [100, 0, 0, 'OLV-1KG', 60], [100, 0, 1, 'OIL-1L', 20], [100, 0, 1, 'OIL-5L', 15], [100, 0, 1, 'OLV-1KG', 20]],
  [[90, 2, 0, 'COF-B1KG', 40], [90, 2, 0, 'COF-G250', 80], [90, 2, 0, 'TEA-G500', 15], [90, 2, 1, 'COF-G250', 20], [90, 2, 1, 'TEA-G500', 15]],
  [[60, 1, 0, 'DAT-1KG', 50], [60, 1, 1, 'DAT-1KG', 25], [60, 1, 0, 'ALM-500', 25]],
  [[45, 3, 0, 'HAR-380', 120], [45, 3, 0, 'CUM-250', 15], [45, 3, 1, 'HAR-380', 20], [45, 3, 1, 'CUM-250', 10]],
  [[30, 2, 0, 'COF-B1KG', 25], [30, 2, 0, 'COF-G250', 70]],
  [[20, 0, 0, 'OIL-1L', 40], [20, 0, 0, 'OIL-5L', 45], [20, 0, 0, 'OLV-1KG', 60], [20, 0, 1, 'OIL-1L', 25], [20, 0, 1, 'OIL-5L', 15], [20, 0, 1, 'OLV-1KG', 15]],
]

/** A fixed pseudo-random sequence, so every run makes the same demo. */
function random(seed: number) {
  let s = seed
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648
    return s / 2147483648
  }
}

async function addDemoData(request: APIRequestContext) {
  const login = await request.post('/api/v1/auth/login', { data: OWNER })
  token = ((await login.json()) as { token: string }).token

  const locations = [
    await call<Created>(request, '/api/v1/locations', { name: 'Tunis shop', country: 'Tunisia' }),
    await call<Created>(request, '/api/v1/locations', { name: 'Sousse shop', country: 'Tunisia' }),
  ]
  const suppliers = [
    await call<Created>(request, '/api/v1/suppliers', { name: 'Huilerie Zitouna', country: 'Tunisia' }),
    await call<Created>(request, '/api/v1/suppliers', { name: 'Kebili Dates Co.', country: 'Tunisia' }),
    await call<Created>(request, '/api/v1/suppliers', { name: 'Hamburg Coffee Import GmbH', country: 'Germany' }),
    await call<Created>(request, '/api/v1/suppliers', { name: 'Anatolia Spice Traders', country: 'Turkey' }),
  ]
  const customers = [
    await call<Created>(request, '/api/v1/customers', { name: 'Sami Ben Ali', country: 'Tunisia' }),
    await call<Created>(request, '/api/v1/customers', { name: 'Café El Medina', country: 'Tunisia' }),
    await call<Created>(request, '/api/v1/customers', { name: 'Amira Trabelsi', country: 'Tunisia' }),
    await call<Created>(request, '/api/v1/customers', { name: 'Restaurant Dar Yasmine', country: 'Tunisia' }),
  ]

  const products = new Map<string, Item & { id: number }>()
  for (const category of CATALOG) {
    const created = await call<Created & { fields: Field[] }>(request, '/api/v1/categories', {
      name: category.name,
      trackingMode: 'LOT',
      fields: category.fields.map((label) => ({ label, type: 'TEXT', scope: 'PRODUCT', required: true, inName: true })),
    })
    for (const item of category.items) {
      const attributes = Object.fromEntries(created.fields.map((f) => [f.key, item.values[f.label]]))
      const product = await call<Created>(request, '/api/v1/products', { categoryId: created.id, sku: item.sku, attributes })
      products.set(item.sku, { ...item, id: product.id })
    }
  }

  // Everything happens in date order, so stock is always there before it is sold.
  type Event = { daysAgo: number; run: () => Promise<void> }
  const events: Event[] = []
  const stock = new Map<string, number>() // location index + sku → pieces, as the story goes

  for (const purchase of PURCHASES) {
    const [daysAgo, supplier] = purchase[0]
    events.push({
      daysAgo,
      run: async () => {
        const created = await call<{ id: string; total: Money }>(request, '/api/v1/purchases', {
          supplierId: suppliers[supplier].id,
          purchaseDate: day(daysAgo),
          currency: 'EUR',
          lines: purchase.map(([, , location, sku, quantity]) => ({
            productId: products.get(sku)!.id,
            locationId: locations[location].id,
            quantity,
            unitPrice: String(products.get(sku)!.buy),
          })),
        })
        for (const [, , location, sku, quantity] of purchase) stock.set(`${location}:${sku}`, (stock.get(`${location}:${sku}`) ?? 0) + quantity)
        // The latest delivery is still owed to the supplier.
        if (daysAgo > 30) {
          await call(request, `/api/v1/purchases/${created.id}/payments`, { amount: created.total, paymentDate: day(daysAgo - 3), method: 'BANK_TRANSFER' })
        }
      },
    })
  }

  const next = random(42)
  const staples = ['OIL-1L', 'OIL-5L', 'DAT-1KG', 'COF-G250', 'HAR-380', 'OLV-1KG']
  const extras = ['COF-B1KG', 'TEA-G500', 'ALM-500', 'CUM-250']
  const sell = (daysAgo: number, location: number, customer: number | null, wanted: [string, number][], unpaid: boolean) =>
    events.push({
      daysAgo,
      run: async () => {
        const lines = wanted.filter(([sku, quantity]) => (stock.get(`${location}:${sku}`) ?? 0) >= quantity)
        if (!lines.length) return
        for (const [sku, quantity] of lines) stock.set(`${location}:${sku}`, stock.get(`${location}:${sku}`)! - quantity)
        const sale = await call<{ id: string; total: Money }>(request, '/api/v1/sales', {
          customerId: customer === null ? null : customers[customer].id,
          locationId: locations[location].id,
          saleDate: day(daysAgo),
          currency: 'EUR',
          lines: lines.map(([sku, quantity]) => ({
            productId: products.get(sku)!.id,
            quantity,
            unitPrice: String(products.get(sku)!.sell),
            warrantyDays: products.get(sku)!.warranty,
          })),
        })
        if (!unpaid) {
          await call(request, `/api/v1/sales/${sale.id}/payments`, { amount: sale.total, paymentDate: day(daysAgo), method: customer === 1 || customer === 3 ? 'BANK_TRANSFER' : next() < 0.7 ? 'CASH' : 'CARD' })
        }
      },
    })

  for (let daysAgo = 158; daysAgo >= 0; daysAgo -= 1) {
    // Business grows: more sales on more days as the months go by.
    const chance = 0.4 + (0.45 * (158 - daysAgo)) / 158
    for (let n = 0; n < 3; n++) {
      if (next() > chance) continue
      const location = next() < 0.65 ? 0 : 1
      const wanted: [string, number][] = [[staples[Math.floor(next() * staples.length)], 1 + Math.floor(next() * 4)]]
      if (next() < 0.6) wanted.push([extras[Math.floor(next() * extras.length)], 1 + Math.floor(next() * 3)])
      if (next() < 0.05) wanted.push(['SAF-1G', 1])
      if (next() < 0.04) wanted.push(['FIG-500', 1 + Math.floor(next() * 2)])
      const customer = next() < 0.3 ? [0, 2][Math.floor(next() * 2)] : null
      const unpaid = customer !== null && daysAgo > 15 && daysAgo < 50 && next() < 0.025
      sell(daysAgo, location, customer, wanted, unpaid)
    }
    // Every week the café and the restaurant order in bulk from the Tunis shop.
    if (daysAgo % 7 === 3) sell(daysAgo, 0, 1, [['COF-B1KG', 3], ['COF-G250', 5]], daysAgo === 31)
    if (daysAgo % 7 === 5) sell(daysAgo, 0, 3, [['OIL-5L', 2], ['OLV-1KG', 4], ['HAR-380', 8]], daysAgo === 26)
  }

  // Running costs every month.
  for (let month = 5; month >= 0; month--) {
    const daysAgo = month * 30 + 5
    events.push({
      daysAgo,
      run: async () => {
        for (const [category, amount, description] of [
          ['PLATFORM_FEES', '29', 'Online shop subscription'],
          ['PACKAGING', '24', 'Bags, jars and labels'],
          ['TRANSPORT', '45', 'Deliveries to Sousse'],
        ] as const) {
          await call(request, '/api/v1/expenses', { category, amount: { amount, currency: 'EUR' }, expenseDate: day(daysAgo), description })
        }
      },
    })
  }

  events.sort((a, b) => b.daysAgo - a.daysAgo)
  for (const event of events) await event.run()
}

async function open(page: Page, language: string, theme: string) {
  await page.addInitScript(
    ([l, t]) => localStorage.setItem('nexus.preferences', JSON.stringify({ language: l, theme: t, currency: 'EUR' })),
    [language, theme],
  )
  await page.goto('/login')
  await page.locator('input[name="username"], input[autocomplete="username"]').first().fill(OWNER.username)
  await page.locator('input[type="password"]').fill(OWNER.password)
  await page.locator('button[type="submit"]').click()
  await expect(page).not.toHaveURL(/\/login/)
}

async function compareWithPrevious(page: Page) {
  await page.locator('.head-tools button').first().click()
  await page.getByRole('button', { name: 'Last 3 months' }).click()
  await page.locator('.period-picker input[type="checkbox"]').check()
  await page.locator('.period-picker button', { hasText: /^Apply|^Anwenden|^Appliquer|^تطبيق/ }).first().click()
}

test.describe.configure({ mode: 'serial' })

test('demo data', async ({ request }) => {
  await addDemoData(request)
})

test('dashboard', async ({ page }) => {
  await open(page, 'en', 'light')
  await compareWithPrevious(page)
  await expect(page.locator('.summary-grid .delta').first()).toBeVisible()
  await page.screenshot({ path: `${OUT}/dashboard.png` })
})

test('analytics', async ({ page }) => {
  await open(page, 'en', 'light')
  await page.goto('/analytics')
  await expect(page.locator('.trend-line').first()).toBeVisible()
  await page.screenshot({ path: `${OUT}/analytics.png`, fullPage: true })
})

test('new sale', async ({ page }) => {
  await open(page, 'en', 'light')
  await page.goto('/sales/new')
  await page.getByRole('combobox', { name: 'Sold from' }).selectOption({ label: 'Tunis shop (Tunisia)' })
  await page.getByRole('combobox', { name: 'Customer' }).selectOption({ label: 'Sami Ben Ali' })
  const product = page.getByRole('combobox', { name: /^Product/ }).first()
  await product.selectOption((await product.locator('option', { hasText: 'OIL-5L' }).getAttribute('value'))!)
  await page.getByLabel('Quantity').first().fill('2')
  await page.getByLabel('Price per piece').first().fill('45')
  await page.getByRole('radio', { name: 'Paid in full' }).check()
  await page.screenshot({ path: `${OUT}/new-sale.png` })
})

test('inventory', async ({ page }) => {
  await open(page, 'en', 'light')
  await page.goto('/inventory')
  await expect(page.locator('table').first()).toBeVisible()
  await page.screenshot({ path: `${OUT}/inventory.png` })
})

test('dark theme', async ({ page }) => {
  await open(page, 'en', 'dark')
  await page.goto('/analytics')
  await expect(page.locator('.trend-line').first()).toBeVisible()
  await page.screenshot({ path: `${OUT}/analytics-dark.png` })
})

test('arabic, right to left', async ({ page }) => {
  await open(page, 'ar', 'light')
  await expect(page.locator('html[dir="rtl"]')).toHaveCount(1)
  await expect(page.locator('.big-number').first()).toBeVisible()
  await page.screenshot({ path: `${OUT}/dashboard-ar.png` })
})
