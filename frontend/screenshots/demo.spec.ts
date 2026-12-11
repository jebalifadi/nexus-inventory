import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

// Demo data for the README: a small phone and accessories trader in Tunisia, six months of work.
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
    name: 'Phones',
    fields: ['Brand', 'Model', 'Storage'],
    items: [
      { sku: 'IP13-128', values: { Brand: 'Apple', Model: 'iPhone 13', Storage: '128 GB' }, buy: 380, sell: 489, warranty: 180 },
      { sku: 'IP14-128', values: { Brand: 'Apple', Model: 'iPhone 14', Storage: '128 GB' }, buy: 470, sell: 599, warranty: 180 },
      { sku: 'S22-128', values: { Brand: 'Samsung', Model: 'Galaxy S22', Storage: '128 GB' }, buy: 300, sell: 399, warranty: 180 },
      { sku: 'A54-128', values: { Brand: 'Samsung', Model: 'Galaxy A54', Storage: '128 GB' }, buy: 210, sell: 289, warranty: 180 },
    ],
  },
  {
    name: 'Accessories',
    fields: ['Type', 'Variant'],
    items: [
      { sku: 'CAB-C2M', values: { Type: 'USB-C cable', Variant: '2 m' }, buy: 1.8, sell: 7, warranty: 0 },
      { sku: 'CHG-20W', values: { Type: 'Charger', Variant: '20 W' }, buy: 4.5, sell: 15, warranty: 30 },
      { sku: 'CASE-IP13', values: { Type: 'Case', Variant: 'iPhone 13' }, buy: 1.2, sell: 9, warranty: 0 },
      { sku: 'BAND-W44', values: { Type: 'Watch band', Variant: '44 mm' }, buy: 2, sell: 8, warranty: 0 },
    ],
  },
  {
    name: 'Laptops',
    fields: ['Brand', 'Model'],
    items: [{ sku: 'T14-G2', values: { Brand: 'Lenovo', Model: 'ThinkPad T14 (refurbished)' }, buy: 420, sell: 590, warranty: 90 }],
  },
]

// What arrives when: [days ago, supplier index, location index, sku, quantity]
const PURCHASES: [number, number, number, string, number][][] = [
  [[170, 0, 0, 'IP13-128', 10], [170, 0, 0, 'S22-128', 8], [170, 0, 1, 'IP13-128', 4], [170, 0, 1, 'S22-128', 4]],
  [[165, 1, 0, 'CAB-C2M', 120], [165, 1, 0, 'CHG-20W', 70], [165, 1, 0, 'CASE-IP13', 90], [165, 1, 1, 'CAB-C2M', 60], [165, 1, 1, 'CHG-20W', 40], [165, 1, 0, 'BAND-W44', 40]],
  [[150, 2, 0, 'T14-G2', 6]],
  [[95, 0, 0, 'IP14-128', 8], [95, 0, 0, 'A54-128', 10], [95, 0, 1, 'A54-128', 6], [95, 0, 1, 'IP14-128', 3]],
  [[60, 0, 0, 'IP13-128', 8], [60, 0, 0, 'S22-128', 6], [60, 0, 1, 'IP13-128', 4]],
  [[45, 1, 0, 'CAB-C2M', 80], [45, 1, 0, 'CASE-IP13', 60], [45, 1, 1, 'CHG-20W', 40]],
  [[20, 0, 0, 'IP14-128', 8], [20, 0, 0, 'A54-128', 8], [20, 0, 1, 'IP14-128', 4]],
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
    await call<Created>(request, '/api/v1/suppliers', { name: 'Mobile Wholesale GmbH', country: 'Germany' }),
    await call<Created>(request, '/api/v1/suppliers', { name: 'Shenzhen Accessories Co.', country: 'China' }),
    await call<Created>(request, '/api/v1/suppliers', { name: 'Refurb Laptops BV', country: 'Netherlands' }),
  ]
  const customers = [
    await call<Created>(request, '/api/v1/customers', { name: 'Sami Ben Ali', country: 'Tunisia' }),
    await call<Created>(request, '/api/v1/customers', { name: 'TechStore Sfax', country: 'Tunisia' }),
    await call<Created>(request, '/api/v1/customers', { name: 'Amira Trabelsi', country: 'Tunisia' }),
    await call<Created>(request, '/api/v1/customers', { name: 'Yassine Gharbi', country: 'Tunisia' }),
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
  const phones = ['IP13-128', 'IP14-128', 'S22-128', 'A54-128']
  const extras = ['CAB-C2M', 'CHG-20W', 'CASE-IP13']
  for (let daysAgo = 162; daysAgo >= 0; daysAgo -= 1) {
    // Business grows: more sales on more days as the months go by.
    const chance = 0.35 + (0.4 * (162 - daysAgo)) / 162
    if (next() > chance) continue
    const location = next() < 0.65 ? 0 : 1
    const wanted: [string, number][] = []
    if (next() < 0.55) wanted.push([phones[Math.floor(next() * phones.length)], 1])
    if (next() < 0.8) wanted.push([extras[Math.floor(next() * extras.length)], 1 + Math.floor(next() * 3)])
    if (daysAgo < 140 && next() < 0.06) wanted.push(['T14-G2', 1])
    const customer = next() < 0.45 ? customers[Math.floor(next() * customers.length)].id : null
    const unpaid = daysAgo > 15 && daysAgo < 50 && next() < 0.08
    events.push({
      daysAgo,
      run: async () => {
        const lines = wanted.filter(([sku, quantity]) => (stock.get(`${location}:${sku}`) ?? 0) >= quantity)
        if (!lines.length) return
        for (const [sku, quantity] of lines) stock.set(`${location}:${sku}`, stock.get(`${location}:${sku}`)! - quantity)
        const sale = await call<{ id: string; total: Money }>(request, '/api/v1/sales', {
          customerId: customer,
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
        if (!(unpaid && customer)) {
          await call(request, `/api/v1/sales/${sale.id}/payments`, { amount: sale.total, paymentDate: day(daysAgo), method: next() < 0.7 ? 'CASH' : 'CARD' })
        }
      },
    })
  }

  // Running costs every month.
  for (let month = 5; month >= 0; month--) {
    const daysAgo = month * 30 + 5
    events.push({
      daysAgo,
      run: async () => {
        for (const [category, amount, description] of [
          ['PLATFORM_FEES', '29', 'Online shop subscription'],
          ['PACKAGING', '18', 'Bags and boxes'],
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
  await page.getByRole('combobox', { name: /^Product/ }).first().selectOption({ index: 1 })
  await page.getByLabel('Quantity').first().fill('1')
  await page.getByLabel('Price per piece').first().fill('599')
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
