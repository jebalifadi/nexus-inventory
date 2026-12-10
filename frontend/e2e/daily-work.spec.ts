import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

const OWNER = { username: 'owner', password: process.env.NEXUS_OWNER_PASSWORD ?? '' }
const today = () => new Date().toLocaleDateString('sv')

test.describe.configure({ mode: 'serial' })

// Products, suppliers and locations are created through the API: these tests are about daily work.
let token = ''
let supplierId = 0
let locationId = 0
let soldProductId = 0
let lostProductId = 0

async function post<T>(request: APIRequestContext, path: string, data: unknown): Promise<T> {
  const response = await request.post(path, { data, headers: { Authorization: `Bearer ${token}` } })
  expect(response.ok(), `POST ${path}: ${await response.text()}`).toBeTruthy()
  return (await response.json()) as T
}

type Created = { id: number }

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Username').fill(OWNER.username)
  await page.getByLabel('Password').fill(OWNER.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
}

const card = (page: Page, title: string) =>
  page.locator('.summary-grid .card.section').filter({ has: page.locator('.eyebrow', { hasText: new RegExp(`^${title}$`) }) })
const bigNumber = (page: Page, title: string) => card(page, title).locator('.big-number')

test.beforeAll(async ({ request }) => {
  const login = await request.post('/api/v1/auth/login', { data: OWNER })
  expect(login.ok()).toBeTruthy()
  token = ((await login.json()) as { token: string }).token
  const category = await post<Created>(request, '/api/v1/categories', { name: 'Cables', trackingMode: 'LOT', fields: [] })
  soldProductId = (await post<Created>(request, '/api/v1/products', { categoryId: category.id, sku: 'SOLD-1', attributes: {} })).id
  lostProductId = (await post<Created>(request, '/api/v1/products', { categoryId: category.id, sku: 'LOST-1', attributes: {} })).id
  locationId = (await post<Created>(request, '/api/v1/locations', { name: 'Tunis shop', country: 'Tunisia' })).id
  supplierId = (await post<Created>(request, '/api/v1/suppliers', { name: 'Cable supplier', country: 'Germany' })).id
})

test('a wrong password is refused, the right one opens the dashboard', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Username').fill(OWNER.username)
  await page.getByLabel('Password').fill('wrong-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page).toHaveURL(/\/login/)

  await signIn(page)
})

test('a purchase puts the goods in stock', async ({ page }) => {
  await signIn(page)
  await page.goto('/purchases/new')
  await page.getByRole('combobox', { name: /^Supplier/ }).selectOption(String(supplierId))
  await page.getByRole('combobox', { name: /^Goods go to/ }).selectOption(String(locationId))
  await page.getByRole('combobox', { name: /^Product/ }).selectOption(String(soldProductId))
  await page.getByLabel('Quantity').fill('10')
  await page.getByLabel('Price per piece').fill('4')
  await page.getByLabel('Not paid yet').check()
  await page.getByRole('button', { name: 'Save purchase' }).click()

  await expect(page).toHaveURL(/\/purchases$/)
  await expect(page.getByText('Cable supplier').first()).toBeVisible()
  await page.goto(`/products/${soldProductId}`)
  await expect(page.getByText('10', { exact: true }).first()).toBeVisible()
})

test('a sale takes goods out of stock, and a payment settles it', async ({ page }) => {
  await signIn(page)
  await page.goto('/sales/new')
  await page.locator('label:has(select)').first().locator('select').selectOption(String(locationId))
  await page.getByRole('combobox', { name: /^Product/ }).selectOption(String(soldProductId))
  await page.getByLabel('Quantity').fill('2')
  await page.getByLabel('Price per piece').fill('10')
  await page.getByLabel('Not paid yet').check()
  await page.getByRole('button', { name: 'Save sale' }).click()
  await expect(page).toHaveURL(/\/sales$/)

  await page.getByRole('button', { name: 'Record payment' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel(/Amount/)).toHaveValue(/^20/)
  await dialog.getByRole('button', { name: 'Save payment' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: 'Record payment' })).toBeHidden()
})

test('lost goods are written off as a loss', async ({ page, request }) => {
  await post(request, '/api/v1/purchases', {
    supplierId,
    purchaseDate: today(),
    currency: 'EUR',
    lines: [{ productId: lostProductId, locationId, quantity: 5, unitPrice: '3' }],
  })
  await signIn(page)
  await page.goto(`/products/${lostProductId}`)
  await page.getByRole('button', { name: 'Remove', exact: true }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Lost' }).click()
  await expect(dialog.getByRole('checkbox')).toBeChecked()
  await dialog.getByRole('button', { name: 'Remove batch' }).click()
  await expect(page.getByText(/counted as a loss/)).toBeVisible()
})

test('the dashboard adds it all up', async ({ page }) => {
  await signIn(page)
  await expect(bigNumber(page, 'Money invested')).toContainText('55.00') // 10 × 4 + 5 × 3
  await expect(bigNumber(page, 'Revenue')).toContainText('20.00')
  await expect(bigNumber(page, 'Costs')).toContainText('15.00') // the lost batch
  await expect(bigNumber(page, 'Profit')).toContainText('3.00') // 20 − 2 × 4 − 15 = −3
  await expect(bigNumber(page, 'Profit').locator('.loss')).toBeVisible()
})

test('analytics shows what sold, what earned and the months', async ({ page, request }, testInfo) => {
  // An earlier month, so the chart has more than one point: 5 at 2 EUR bought, 2 sold at 15.
  const daysAgo = (n: number) => {
    const d = new Date()
    d.setDate(d.getDate() - n)
    return d.toLocaleDateString('sv')
  }
  await post(request, '/api/v1/purchases', {
    supplierId,
    purchaseDate: daysAgo(40),
    currency: 'EUR',
    lines: [{ productId: soldProductId, locationId, quantity: 5, unitPrice: '2' }],
  })
  await post(request, '/api/v1/sales', {
    locationId,
    saleDate: daysAgo(35),
    currency: 'EUR',
    lines: [{ productId: soldProductId, quantity: 2, unitPrice: '15', warrantyDays: 0 }],
  })

  await signIn(page)
  await page.goto('/analytics')
  const sales = page.getByRole('region', { name: 'Sales by' })
  await expect(sales.getByRole('row', { name: /SOLD-1/ })).toContainText('4')
  await expect(sales.getByRole('row', { name: /SOLD-1/ })).toContainText('50.00') // 20 + 30
  await sales.getByRole('button', { name: 'Category', exact: true }).click()
  await expect(sales.getByRole('row', { name: /Cables/ })).toContainText('38.00') // 2 × 6 + 2 × 13
  await expect(page.getByText('Nothing has been in stock that long.')).toBeVisible()
  await expect(page.getByRole('img', { name: 'Revenue and profit over time' })).toBeVisible()

  // A row opens the sales behind it.
  await sales.getByRole('button', { name: 'Product', exact: true }).click()
  await sales.getByRole('button', { name: 'SOLD-1' }).click()
  const behind = page.getByRole('dialog', { name: 'Sales: SOLD-1' })
  await expect(behind.getByRole('row')).toHaveCount(3) // the header and the two sales
  await behind.getByRole('button', { name: 'Close' }).click()

  // Comparing adds the change on the figures.
  await page.locator('.head-tools button').first().click()
  await page.getByRole('checkbox', { name: 'Compare with the previous period' }).check()
  await page.getByRole('button', { name: /^Apply/ }).click()
  // Margin and days to sell need sales in both periods, and the previous one had none.
  await expect(page.locator('.kpi .delta')).toHaveCount(4)

  // A hidden card stays hidden on the next visit, until the layout is reset.
  await page.getByRole('button', { name: 'Customize' }).click()
  // Listen before clicking: the save may answer before a later listener starts.
  const saved = page.waitForResponse((r) => r.url().includes('/api/v1/layouts/analytics') && r.request().method() === 'PUT')
  await page.getByRole('group', { name: 'Slow-moving stock' }).getByRole('button', { name: 'Hide' }).click()
  await expect(page.getByRole('region', { name: 'Slow-moving stock' })).toHaveCount(0)
  await saved
  await page.reload()
  await expect(page.getByRole('region', { name: 'Sales by' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Slow-moving stock' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Customize' }).click()
  await page.getByRole('button', { name: 'Reset to the shared layout' }).click()
  await expect(page.getByRole('region', { name: 'Slow-moving stock' })).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()
  await page.screenshot({ path: testInfo.outputPath('analytics-light.png'), fullPage: true })

  // The readout follows the pointer.
  await page.locator('.trend-hit').hover()
  await expect(page.locator('.trend-tip')).toBeVisible()
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: testInfo.outputPath('analytics-dark.png'), fullPage: true })
})

test('alerts list low stock, overdue money and warranties about to end', async ({ page, request }, testInfo) => {
  // Sold 35 days ago with a 40-day warranty: 5 days to go.
  const soldOn = new Date()
  soldOn.setDate(soldOn.getDate() - 35)
  await post(request, '/api/v1/sales', {
    locationId,
    saleDate: soldOn.toLocaleDateString('sv'),
    currency: 'EUR',
    lines: [{ productId: soldProductId, quantity: 1, unitPrice: '15', warrantyDays: 40 }],
  })

  await signIn(page)
  await expect(page.getByRole('link', { name: /things need attention/ })).toBeVisible()
  await page.getByRole('link', { name: /^Alerts/ }).click()
  await expect(page.getByRole('heading', { name: /Low stock/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /LOST-1/ })).toBeVisible() // its whole batch was written off
  await expect(page.getByRole('heading', { name: /Customers who owe you/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: /Suppliers you owe/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /5 days left/ })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('alerts.png'), fullPage: true })
})

test('comparing periods shows a change on all four cards', async ({ page }) => {
  await signIn(page)
  await page.locator('.head-tools button').first().click()
  await page.getByRole('checkbox', { name: 'Compare with the previous period' }).check()
  await page.getByRole('button', { name: /^Apply/ }).click()
  await expect(page.locator('.summary-grid .delta')).toHaveCount(4)
})

test('a currency chosen earlier on this computer moves to the business settings', async ({ page, request }) => {
  await page.addInitScript(() =>
    localStorage.setItem('nexus.preferences', JSON.stringify({ language: 'en', theme: 'system', currency: 'USD' })),
  )
  await signIn(page)
  const headers = { Authorization: `Bearer ${token}` }
  await expect
    .poll(async () => ((await (await request.get('/api/v1/settings', { headers })).json()) as { currency: string | null }).currency)
    .toBe('USD')
})

test('the dashboard follows the Settings currency and asks for a missing rate', async ({ page, request }) => {
  await signIn(page)
  await page.goto('/settings')
  await expect(page.getByText(/^Version \d+\.\d+\.\d+$/)).toBeVisible()
  await page.getByRole('combobox', { name: /^Default currency/ }).selectOption('TND')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('status')).toHaveText('Saved.')
  await page.goto('/dashboard')
  await expect(page.getByText('Some amounts cannot be converted to TND')).toBeVisible()
  await expect(page.getByRole('link', { name: /EUR → TND/ })).toBeVisible()

  await post(request, '/api/v1/exchange-rates', { base: 'EUR', quote: 'TND', rate: '3', rateDate: today() })
  await page.reload()

  await expect(page.getByText('Some amounts cannot be converted to TND')).toBeHidden()
  await expect(bigNumber(page, 'Money invested')).toContainText('165.000')
  await expect(bigNumber(page, 'Revenue')).toContainText('60.000')
  await expect(bigNumber(page, 'Profit')).toContainText('9.000')
})

test('business settings are the same on another computer', async ({ page }) => {
  await signIn(page) // a new browser profile: nothing saved locally
  await expect(page.getByRole('link', { name: 'Currency: TND' })).toBeVisible()
  await expect(bigNumber(page, 'Revenue')).toContainText('60.000')

  await page.goto('/settings')
  await expect(page.getByRole('spinbutton', { name: /^Low-stock limit/ })).toHaveValue('5')
  await page.getByRole('spinbutton', { name: /^Payment reminder/ }).fill('45')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('status')).toHaveText('Saved.')
  await page.reload()
  await expect(page.getByRole('spinbutton', { name: /^Payment reminder/ })).toHaveValue('45')
})
