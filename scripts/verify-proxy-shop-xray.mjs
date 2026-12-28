import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import puppeteer from 'puppeteer'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { generateXrayConfig } from '../src/main/utils.js'

const [browserPath, xrayPath] = process.argv.slice(2)
assert.ok(browserPath && xrayPath)
const service = createServer((request,response) => {
  response.end(request.url.includes('shop.invalid') ? '<html><body>LOCAL_PROXY_OK</body></html>' : '')
})
service.on('connect', (request,socket) => {
  if(request.url !== 'shop.invalid:80') return socket.destroy()
  socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
  socket.once('data',()=>socket.end('HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nConnection: close\r\n\r\n<html><body>LOCAL_PROXY_OK</body></html>'))
})
service.listen(0,'127.0.0.1')
await once(service,'listening')
const slot = createServer()
slot.listen(0,'127.0.0.1')
await once(slot,'listening')
const port = slot.address().port
slot.close()
const child = spawn(xrayPath,['-c','stdin:'],{windowsHide:true})
child.stdout.resume()
child.stderr.resume()
const config = generateXrayConfig('http://127.0.0.1:' + service.address().port, port)
child.stdin.end(JSON.stringify(config))
let browser
try {
  await delay(800)
  assert.equal(child.exitCode,null)
  browser = await puppeteer.launch({
    executablePath: browserPath, pipe: true,
    args: ['--disable-background-networking', '--disable-component-update', '--disable-quic',
      '--proxy-server=socks5://127.0.0.1:' + port, '--proxy-bypass-list=<-loopback>',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
  })
  const page = await browser.newPage()
  await page.setCacheEnabled(false)
  await page.goto('http://shop.invalid/')
  assert.match(await page.content(), /LOCAL_PROXY_OK/)
  const stopped = once(child, 'close')
  child.kill()
  await stopped
  await assert.rejects(page.goto('http://shop.invalid/after-stop'), /ERR_(PROXY_CONNECTION_FAILED|SOCKS_CONNECTION_FAILED)/)
  console.log('PASS isolated Chromium through Xray stdin and blocked after shutdown')
} finally {
  child.kill()
  service.closeAllConnections()
  service.close()
  await browser?.close()
}
