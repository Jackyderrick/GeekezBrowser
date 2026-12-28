import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { generateXrayConfig } from '../src/main/utils.js'
import { join } from 'node:path'
import { rmSync } from 'node:fs'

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
const child = spawn(xrayPath,['run','-c','stdin:'],{windowsHide:true})
child.stdout.resume()
child.stderr.resume()
const config = generateXrayConfig('http://127.0.0.1:' + service.address().port, port)
child.stdin.end(JSON.stringify(config))
const directory = mkdtempSync(join(process.cwd(), '..', 'proxy-smoke-'))
try {
  await delay(800)
  assert.equal(child.exitCode,null)
  const browse = async () => {
    const browser=spawn(browserPath,['--headless=new','--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--disable-quic','--no-default-browser-check','--user-data-dir='+directory,'--proxy-server=socks5://127.0.0.1:'+port,'--proxy-bypass-list=<-loopback>','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--dump-dom','http://shop.invalid/'],{windowsHide:true,timeout:20000})
    let html=''
    browser.stdout.on('data',chunk=>html+=chunk)
    browser.stderr.resume()
    await once(browser,'close')
    return html
  }
  const html = await browse()
  assert.ok(html.includes('LOCAL_PROXY_OK'),html.match(/ERR_[A-Z_]+/)?.[0])
  const stopped = once(child, 'close')
  child.kill()
  await stopped
  assert.match(await browse(), /ERR_(PROXY_CONNECTION_FAILED|SOCKS_CONNECTION_FAILED)/)
  console.log('PASS isolated Chromium through Xray stdin and blocked after shutdown')
} finally {
  child.kill()
  service.closeAllConnections()
  service.close()
  rmSync(directory, { recursive: true, force: true, maxRetries: 5 })
}
