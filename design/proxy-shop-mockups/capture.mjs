import assert from 'node:assert/strict'
import { globSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import puppeteer from 'puppeteer'

const directory = fileURLToPath(new URL('.', import.meta.url))
const output = join(directory, 'png')
const check = process.argv.includes('--check')
const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH ||
  globSync('resources/puppeteer/chrome/*/*/{chrome,chrome.exe}', { cwd: resolve(directory, '../..'), absolute: true })[0]
const screens = [
  ['01-shop', 'index.html#buy', '可购 128 条', '¥300.00', '核对订单'],
  ['02-confirm-order', 'index.html#confirm', '确认下单', '预留库存 15 分钟'],
  ['03-orders', 'index.html#orders', '待付款', '已完成', '查看已购项'],
  ['04-checkout', 'index.html#checkout', '受限收银台', '本机同源', '打开测试收银台'],
  ['05-purchases', 'index.html#assets', '单条续费', '关联环境', 'US-DEMO-016'],
  ['06-renew', 'index.html#renew', '续费仅限当前 1 条', '¥60.00', '核对续费'],
  ['07-confirm-renew', 'index.html#review-renew', '本次续费仅适用于所选资产'],
  ['08-link', 'index.html#links', '模拟环境 02', '运行中，禁止修改'],
  ['09-confirm-link', 'index.html#change-link', '确认关联', 'US-DEMO-015'],
  ['10-inventory', 'inventory.html', '库存总量', '已激活并分配', '库存明细'],
  ['11-add-stock', 'inventory.html#add', '新增库存', '补充数量', '220 条'],
  ['12-confirm-stock', 'inventory.html#verify', '确认添加 20 条合成记录'],
  ['13-showcase', 'showcase.html', '美国独享家宽', '买完即用', '不落盘托管']
]

async function inspectScreen(page) {
  return page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(Array.from(document.images, image => image.decode()))
    const active = document.querySelector('.veil:target') || document.querySelector('main')
    const stamp = document.querySelector('.stamp')
    const rect = stamp.getBoundingClientRect()
    const visibleStamp = stamp.contains(document.elementFromPoint(rect.x + 6, rect.y + 6))
    const overflow = Array.from(document.querySelectorAll('body *'))
      .filter(element => element instanceof HTMLElement && element.clientHeight &&
        (element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1))
      .map(element => element.outerHTML.slice(0, 60))
    return {
      stamp: visibleStamp && stamp.innerText.trim(),
      text: active.innerText,
      overflow,
      size: [document.documentElement.scrollWidth, document.documentElement.scrollHeight]
    }
  })
}

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  pipe: true,
  args: ['--disable-background-networking', '--force-color-profile=srgb']
})
try {
  if (!check) await mkdir(output, { recursive: true })
  console.log(await browser.version())
  const [page] = await browser.pages()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.setRequestInterception(true)
  page.on('request', request => {
    if (request.url().startsWith(pathToFileURL(directory).href) || request.url().startsWith('data:')) {
      return request.continue()
    }
    errors.push('设计稿尝试加载目录外的资源')
    return request.abort()
  })
  for (const [name, source, ...required] of screens) {
    const [width, height] = source === 'showcase.html' ? [1920, 1080] : [1440, 900]
    await page.setViewport({ width, height, deviceScaleFactor: 1 })
    await page.goto(new URL(source, import.meta.url).href, { waitUntil: 'load' })
    const frame = await inspectScreen(page)
    assert.equal(frame.stamp, '设计效果图 / 示意', name)
    assert.deepEqual(frame.size, [width, height], name)
    assert.deepEqual(frame.overflow, [])
    for (const text of required) assert.ok(frame.text.includes(text), name + ' 缺少 ' + text)
    const png = Buffer.from(await page.screenshot({ type: 'png' }))
    assert.deepEqual(errors, [])
    assert.equal(png.toString('ascii', 1, 4), 'PNG')
    assert.equal(png.readUInt32BE(16), width)
    assert.equal(png.readUInt32BE(20), height)
    const file = join(output, name + '.png')
    if (check) assert.ok(png.equals(await readFile(file)), name + ' 与已提交的 PNG 不同')
    else await writeFile(file, png)
    console.log(check ? '已核对' : '已导出', width + '×' + height, file)
  }
} finally {
  await browser.close()
}
