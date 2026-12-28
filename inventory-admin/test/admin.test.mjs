import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { globSync, mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test, before, after } from 'node:test'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer'

const entry = new URL('../index.html', import.meta.url)
const html = readFileSync(entry, 'utf8').replaceAll('\r\n', '\n')
const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8')
const origin = 'http://127.0.0.1:17658'
const apiUrl = origin + '/admin/api/inventory'
const sku = 'us_res_static'
const root = fileURLToPath(new URL('../../', import.meta.url))
const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || globSync(
  ['resources/puppeteer/chrome/*/chrome-linux*/chrome', 'resources/puppeteer/chrome/*/chrome-win*/chrome.exe'],
  { cwd: root }
).map(path => resolve(root, path))[0]
let browser

before(async () => {
  const args = ['--disable-background-networking']
  browser = await puppeteer.launch({ executablePath, args })
})

after(async () => { await browser?.close() })

function inventory(...items) {
  const counts = { available: 0, reserved: 0, active: 0, expired: 0, released: 0 }
  for (const item of items) counts[item.status]++
  return { items, counts }
}

function unit(id, status = 'available', expiresAt = null) {
  return { id, status, expiresAt, sku }
}

function json(value, status = 200) {
  return { status, contentType: 'application/json', body: JSON.stringify(value) }
}

async function openPage(context, respond, url = origin + '/admin/') {
  const page = await browser.newPage()
  const unexpected = []
  const errors = []
  const requests = []
  page.setDefaultTimeout(4000)
  await page.setViewport({ width: 1440, height: 900 })
  page.on('pageerror', error => errors.push(error.message))
  await page.setRequestInterception(true)
  page.on('request', async request => {
    const target = request.url()
    if (target.startsWith('data:')) return request.continue()
    if (url.startsWith('file:') && [entry.href, new URL('./styles.css', entry).href, new URL('./preview.js', entry).href].includes(target)) return request.continue()
    if (target.split('#')[0] === url.split('#')[0]) return request.respond({ contentType: 'text/html; charset=utf-8', body: html })
    if (target === new URL('styles.css', url).href) return request.respond({ contentType: 'text/css', body: css })
    if (target === apiUrl && respond) {
      const record = { method: request.method(), body: request.postData(), headers: Object.keys(request.headers()) }
      requests.push(record)
      const reply = await respond(record)
      if (reply === 'abort') return request.abort('failed')
      return request.respond(reply)
    }
    unexpected.push(new URL(target).pathname)
    return request.abort('blockedbyclient')
  })
  context.after(async () => {
    await page.close()
    assert.deepEqual(unexpected, [])
    assert.deepEqual(errors, [])
  })
  await page.goto(url)
  await page.waitForSelector('#results[aria-busy="false"]')
  return { page, requests }
}

const text = (page, selector) => page.$eval(selector, node => node.textContent)
const disabled = (page, selector) => page.$eval(selector, node => node.disabled)
const idle = page => page.waitForSelector('#results[aria-busy="false"]')
const rows = page => page.$$eval('#items tr', nodes => nodes.length)

async function input(page, selector, value) {
  await page.$eval(selector, (node, next) => {
    node.value = next
    node.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
}

async function review(page, amount) {
  await page.click('#add')
  await input(page, '#quantity', amount)
  await page.click('#submit')
  await page.waitForSelector('#confirmation:not([hidden])')
}

async function confirm(page) {
  await page.click('#submit')
  await page.waitForSelector('dialog:not([open])')
  await idle(page)
}

test('托管入口的脚本摘要正确，仅依赖相对样式表', () => {
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1]
  const digest = createHash('sha256').update(script).digest('base64')
  assert.ok(html.includes("'sha256-" + digest + "'"))
  assert.match(html, /Inventory Admin/)
  assert.ok(html.includes('href="./styles.css"'))
  assert.doesNotMatch(html, /<script\s+src|localStorage|sessionStorage|document\.cookie|innerHTML/)
  assert.doesNotMatch(css, /@import|url\(/)
})

test('本地预览显式开启且与库存接口隔离，支持过滤、排序、分页及内存编辑', async context => {
  const { page } = await openPage(context, null, entry.href)
  assert.equal(await disabled(page, '#add'), true)
  assert.equal(await text(page, '#total'), '—')
  assert.equal(await page.evaluate(() => typeof window.createInventoryPreview), 'undefined')
  await page.click('#recover')
  await page.waitForSelector('#items tr')
  assert.equal(await text(page, '#mode'), '合成数据预览')
  assert.equal(await text(page, '.brand'), '外贸指纹浏览器')
  assert.match(await page.title(), /外贸指纹浏览器/)
  if (process.env.INVENTORY_TEST_SCREENSHOTS === '1') {
    const output = new URL('../screenshots/', import.meta.url)
    mkdirSync(output, { recursive: true })
    const capture = (name, fullPage) => page.screenshot({ path: fileURLToPath(new URL(name + '.png', output)), fullPage })
    await page.mouse.move(0, 0)
    await page.evaluate(() => document.fonts.ready)
    await capture('desktop', true)
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 })
    await capture('mobile', false)
    await page.setViewport({ width: 1440, height: 900 })
    await review(page, '12')
    await page.mouse.move(0, 0)
    await capture('confirmation', false)
    await page.keyboard.press('Escape')
  }
  assert.equal(await text(page, '#total'), '48')
  assert.deepEqual(await page.$$eval('#statuses strong', nodes => nodes.map(node => node.textContent)), ['24', '4', '12', '4', '4'])
  assert.equal(await rows(page), 10)
  await page.click('#next')
  assert.match(await text(page, '#range'), /11–20/)
  await page.click('[data-filter="reserved"]')
  assert.equal(await rows(page), 4)
  assert.equal(await disabled(page, '#previous'), true)
  await page.select('#expiry', 'none')
  assert.match(await text(page, '#empty-title'), /没有匹配/)
  await page.click('#recover')
  await input(page, '#query', ' INV_US_01280 ')
  assert.equal(await rows(page), 1)
  await input(page, '#query', 'RES_STATIC')
  await page.select('#expiry', 'day')
  assert.equal(await rows(page), 8)
  await page.select('#expiry', 'week')
  assert.equal(await rows(page), 10)
  assert.match(await text(page, '#range'), /共 12 条/)
  await page.select('#expiry', 'past')
  assert.equal(await rows(page), 4)
  await page.select('#expiry', '')
  await page.click('#sort-expiry')
  assert.equal(await text(page, '.remaining'), '已到期')
  await page.click('#sort-expiry')
  assert.match(await text(page, '.remaining'), /天/)
  await review(page, '3')
  await confirm(page)
  assert.equal(await text(page, '#total'), '51')
  assert.match(await text(page, '#message'), /未写入服务/)
  await page.reload()
  assert.equal(await text(page, '#total'), '—')
  await page.click('#recover')
  await page.waitForSelector('#items tr')
  assert.equal(await text(page, '#total'), '48')
})

test('界面只显示美国 SKU，保留 UTC 与空值，按文本显示编号，窄屏无横向溢出', async context => {
  const longId = 'inv_12345678-1234-4321-1234-123456789123'
  const payload = inventory(unit(longId, 'active', '2040-10-10T12:13:14.123Z'), unit('<strong>示例</strong>'), { ...unit('other'), sku: 'another' })
  const { page, requests } = await openPage(context, () => json(payload), origin + '/admin/index.html#preview')
  assert.equal(await text(page, '#mode'), '本地演示')
  assert.equal(await text(page, '#total'), '2')
  assert.equal(await text(page, '#count-available'), '1')
  assert.equal(await text(page, 'time'), '2040-10-10 12:13:14')
  assert.equal(await text(page, 'tr:last-child .deadline'), '—')
  assert.equal(await text(page, 'tr:last-child code'), '<strong>示例</strong>')
  assert.equal(await page.$('#items strong'), null)
  for (const width of [320, 390, 701, 768, 1024, 1440]) {
    await page.setViewport({ width, height: 850 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    assert.equal(await page.$eval('td code', node => node.scrollWidth <= node.clientWidth + 1), true)
  }
  assert.deepEqual(requests.map(request => request.method), ['GET'])
})

test('新建前必须校验数量并确认，支持返回、取消和键盘退出', async context => {
  const { page, requests } = await openPage(context, () => json(inventory()))
  assert.match(await text(page, '#empty-title'), /暂无美国库存/)
  await page.click('#recover')
  for (const value of ['', '0', '-1', '+1', '1.2', '1e2', '100001', 'NaN']) {
    await input(page, '#quantity', value)
    await page.click('#submit')
    assert.equal(await page.$eval('#quantity', node => node.getAttribute('aria-invalid')), 'true')
  }
  await input(page, '#quantity', '100000')
  await page.click('#increase')
  await page.click('#submit')
  assert.match(await text(page, '#confirmation'), /100,000/)
  await page.click('#cancel')
  await page.click('#decrease')
  assert.equal(await page.$eval('#quantity', node => node.value), '99999')
  await page.click('#cancel')
  await page.click('#add')
  await page.click('#submit', { count: 2 })
  assert.equal(await page.$eval('#dialog', node => node.open), true)
  await page.keyboard.press('Escape')
  assert.equal(await page.$eval('#dialog', node => node.open), false)
  assert.equal(requests.length, 1)
})

test('只向同源提交一次，等待 POST 时锁定，确认后重新 GET 并使用权威数据', async context => {
  const response = Promise.withResolvers()
  let added = false
  const { page, requests } = await openPage(context, record => {
    if (record.method === 'GET') return json(added ? inventory(unit('one'), unit('two'), unit('three')) : inventory())
    return response.promise
  })
  await review(page, '2')
  assert.equal(requests.length, 1)
  await page.click('#submit')
  await page.waitForSelector('#submit:disabled')
  assert.equal(await disabled(page, '#submit'), true)
  assert.equal(await disabled(page, '#reload'), true)
  await page.evaluate(() => document.querySelector('form').requestSubmit())
  await page.keyboard.press('Escape')
  assert.equal(await page.$eval('dialog', node => node.open), true)
  assert.equal(await text(page, '#total'), '0')
  added = true
  response.resolve(json({ created: 2 }, 201))
  await page.waitForSelector('#items tr')
  assert.equal(await text(page, '#total'), '3')
  assert.match(await text(page, '#message'), /确认新增 2/)
  assert.deepEqual(requests.map(record => record.method), ['GET', 'POST', 'GET'])
  assert.deepEqual(JSON.parse(requests[1].body), { sku, quantity: 2 })
  assert.ok(requests[1].headers.includes('content-type'))
  assert.equal(requests.some(record => record.headers.some(key => /authorization|auth|key/i.test(key))), false)
})

test('拒绝、断线与异常回包均不得伪造成功或自动重试，刷新后才允许再提交', async context => {
  let reply
  const { page, requests } = await openPage(context, record => record.method === 'GET' ? json(inventory(unit('existing'))) : reply)
  for (const failure of [json({ error: 'INVALID_ADMIN_SOURCE', message: 'raw-text' }, 403), json({}, 500), 'abort', json({ created: 0 }), json({ created: '1' }), { status: 200, body: 'invalid' }]) {
    reply = failure
    await review(page, '1')
    await confirm(page)
    assert.equal(await disabled(page, '#add'), true)
    assert.match(await text(page, '#message'), /请先刷新/)
    assert.doesNotMatch(await text(page, '#message'), /raw-text|确认新增/)
    assert.equal(requests.at(-1).method, 'POST')
    await page.click('#reload')
    await idle(page)
    assert.equal(await text(page, '#total'), '1')
    assert.equal(await disabled(page, '#add'), false)
  }
  assert.equal(requests.filter(record => record.method === 'POST').length, 6)
})

test('提交已确认但刷新失败时标记旧数据，管理权限失效时移除明细', async context => {
  const replies = [json(inventory(unit('existing'))), json({ created: 1 }), 'abort', json({}, 401), json(inventory(unit('fresh'), unit('new')))]
  const { page } = await openPage(context, () => replies.shift())
  await review(page, '1')
  await confirm(page)
  assert.match(await text(page, '#message'), /已确认新增 1.*刷新失败/)
  assert.match(await text(page, '#updated'), /旧数据/)
  assert.equal(await text(page, '#total'), '1')
  assert.equal(await disabled(page, '#add'), true)
  await page.click('#reload')
  await idle(page)
  assert.equal(await rows(page), 0)
  assert.match(await text(page, '#message'), /管理会话/)
  await page.click('#recover')
  await idle(page)
  assert.equal(await text(page, '#total'), '2')
})

test('管理接口关闭、格式无效、计数不一致或日期异常时禁止写入', async context => {
  const invalid = [
    json({ error: 'ADMIN_DISABLED', message: 'disabled' }, 404),
    json({ items: [] }),
    json({ ...inventory(), items: [unit('bad-count')] }),
    json(inventory(unit('duplicate'), unit('duplicate'))),
    json(inventory(unit('bad-status', 'other'))),
    json(inventory(unit('date', 'active', '2026-02-31T18:45:00Z'))),
    json(inventory(unit('date', 'active', '2026-01-02T18:45:00'))),
    { status: 200, body: '<html>not json</html>' }
  ]
  const { page } = await openPage(context, () => invalid.shift())
  do {
    assert.equal(await disabled(page, '#add'), true)
    assert.equal(await text(page, '#total'), '—')
    assert.match(await text(page, '#message'), /刷新失败/)
    if (!invalid.length) break
    await page.click('#recover')
    await idle(page)
  } while (true)
})

test('非回环地址不请求库存，也不开放预览或写入', async context => {
  const { page } = await openPage(context, null, 'https://inventory.invalid/admin/#preview')
  assert.equal(await disabled(page, '#add'), true)
  assert.equal(await disabled(page, '#reload'), true)
  assert.equal(await page.$eval('#recover', node => node.hidden), true)
  assert.match(await text(page, '#empty-title'), /不可用/)
})

test('写入超时后解除界面锁定，禁止自动重发或继续补充', async context => {
  const { page, requests } = await openPage(context, record => {
    if (record.method === 'POST') return new Promise(() => {})
    return json(inventory(unit('before-timeout')))
  })
  await review(page, '1')
  await page.click('#submit')
  await page.waitForSelector('#message.error', { timeout: 21000 })
  assert.match(await text(page, '#message'), /超时.*请先刷新/)
  assert.equal(await text(page, '#total'), '1')
  assert.equal(await disabled(page, '#add'), true)
  assert.equal(await disabled(page, '#reload'), false)
  assert.deepEqual(requests.map(record => record.method), ['GET', 'POST'])
})
