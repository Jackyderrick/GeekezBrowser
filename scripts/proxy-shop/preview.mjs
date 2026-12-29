import { globSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import puppeteer from 'puppeteer';

const require = createRequire(import.meta.url);

function createPreviewApi(language, options) {
    const { registerProxyShop } = require('../../out/main/proxy-shop.js');
    const handlers = new Map();
    const sender = {};
    registerProxyShop({
        ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
        isTrustedSender: event => event === sender,
        isPackaged: false,
        demoEnabled: true,
        ...options
    });

    const settings = { lang: language };
    const empty = { success: true, data: [] };
    const desktop = new Map([
        ['get-settings', settings],
        ['get-app-info', { version: 'DEMO', platform: process.platform }],
        ['get-profiles', []],
        ['get-running-ids', []],
        ['get-user-extensions', []],
        ['account-vault-list-summaries', empty],
        ['list-recycle-bin', empty],
        ['cloud-auth-get-state', { ok: true, data: { authenticated: false, apiBaseUrl: 'offline' } }]
    ]);
    const electron = {
        contextBridge: { exposeInMainWorld: (_, bridge) => { api = bridge; } },
        ipcRenderer: {
            invoke: async (name, payload) => {
                if (handlers.has(name)) return handlers.get(name)(sender, payload);
                return desktop.get(name) ?? null;
            }
        }
    };
    let api;
    runInNewContext(readFileSync(new URL('../../out/preload/index.js', import.meta.url), 'utf8'), {
        require: name => {
            if (name === 'electron') return electron;
            throw new Error('Unsupported preview dependency');
        }
    });
    const preloadInvoke = api.invoke;
    const demoLinkAllowed = options?.isPackaged !== true && (options?.demoEnabled === undefined || options.demoEnabled === true);
    api = {
        ...api,
        invoke: (name, payload) => {
            if (name === 'proxy-shop-demo-link' && demoLinkAllowed && handlers.has(name)) {
                return handlers.get(name)(sender, payload);
            }
            return preloadInvoke(name, payload);
        }
    };
    return api;
}

export async function launchPreview({ language = 'cn', headless = true, width = 1280, height = 800, options, intercept } = {}) {
    const api = createPreviewApi(language, options);
    const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH
        || globSync('resources/puppeteer/chrome/*/*/{chrome,chrome.exe}')[0];
    const browser = await puppeteer.launch({
        executablePath, headless, pipe: true,
        defaultViewport: headless ? { width, height } : null,
        args: ['--allow-file-access-from-files', '--disable-background-networking', '--no-first-run', '--window-size=1280,800']
    });
    try {
        const [page] = await browser.pages();
        const errors = [];
        const blockedRequests = [];
        const renderer = new URL('../../out/renderer/', import.meta.url).href;
        await page.setRequestInterception(true);
        page.on('request', request => {
            if (request.url().startsWith(renderer)) return request.continue();
            blockedRequests.push(request.resourceType());
            return request.abort();
        });
        page.on('pageerror', error => errors.push(error.message));
        await page.exposeFunction('previewInvoke', async (name, payload) => {
            const invoke = () => api.invoke(name, payload);
            return intercept ? intercept(name, payload, invoke) : invoke();
        });
        await page.evaluateOnNewDocument(lang => {
            localStorage.setItem('geekez_lang', lang);
            window.electronAPI = {
                invoke: window.previewInvoke,
                getSettings: () => window.previewInvoke('get-settings'),
                onCloudAuthState: callback => {
                    window.changeTestSession = callback;
                    return () => { delete window.changeTestSession; };
                }
            };
        }, language);
        await page.goto(renderer + 'index.html');
        await page.waitForSelector('[data-nav="proxy-shop"]', { timeout: 5000 });
        await page.click('[data-nav="proxy-shop"]');
        await page.waitForSelector('#proxyShopModal[open]', { timeout: 5000 });
        return { browser, page, errors, blockedRequests };
    } catch (error) {
        await browser.close();
        throw error;
    }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    const { browser } = await launchPreview({ headless: false, language: process.argv.includes('--en') ? 'en' : 'cn' });
    console.log('本地演示已启动。仅商城可用。关闭浏览器后清空模拟数据。');
    await new Promise(resolve => browser.once('disconnected', resolve));
}
