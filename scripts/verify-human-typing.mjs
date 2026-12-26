import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import http from 'node:http';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const MAIN_INDEX_PATH = path.join(REPO_ROOT, 'src', 'main', 'index.js');
const GUARD_DIR = path.join(REPO_ROOT, 'src', 'main', 'guard');
const BACKGROUND_PATH = path.join(GUARD_DIR, 'background.js');
const CONTENT_PATH = path.join(GUARD_DIR, 'content-human-typing.js');
const SETTINGS_STORE_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'src', 'store', 'useSettingsStore.js');
const ADVANCED_SETTINGS_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'src', 'components', 'AdvancedSettings.vue');
const I18N_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'i18n.js');
const ZH_LOCALE_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'locales', 'zh-CN.js');
const KERNEL_PATH = process.env.HUMAN_TYPING_KERNEL
    || 'E:/Users/Administrator/AppData/Local/Programs/外贸指纹浏览器/resources/kernels/fingerprint-chromium-148.0.7778.215-win32-x64/ungoogled-chromium_148.0.7778.215-1.1_windows_x64/chrome.exe';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail = '') {
    if (condition) {
        passed += 1;
        console.log(`PASS | ${name}`);
        return;
    }
    failed += 1;
    failures.push(name);
    console.log(`FAIL | ${name}${detail ? ` | ${detail}` : ''}`);
}

function equalValue(name, actual, expected) {
    check(name, Object.is(actual, expected), `expected ${JSON.stringify(expected)} got ${JSON.stringify(actual)}`);
}

function extractFunctionSource(fileContent, signature) {
    const startIndex = fileContent.indexOf(signature);
    assert.notEqual(startIndex, -1, `Function signature not found: ${signature}`);
    const openBraceIndex = fileContent.indexOf('{', startIndex + signature.length);
    assert.notEqual(openBraceIndex, -1, `Opening brace not found for: ${signature}`);
    let depth = 0;
    let inSingleQuote = false;
    let inDoubleQuote = false;
    let inTemplate = false;
    let escaped = false;
    for (let index = openBraceIndex; index < fileContent.length; index += 1) {
        const ch = fileContent[index];
        if (escaped) {
            escaped = false;
            continue;
        }
        if (ch === '\\' && (inSingleQuote || inDoubleQuote || inTemplate)) {
            escaped = true;
            continue;
        }
        if (!inDoubleQuote && !inTemplate && ch === '\'') {
            inSingleQuote = !inSingleQuote;
            continue;
        }
        if (!inSingleQuote && !inTemplate && ch === '"') {
            inDoubleQuote = !inDoubleQuote;
            continue;
        }
        if (!inSingleQuote && !inDoubleQuote && ch === '`') {
            inTemplate = !inTemplate;
            continue;
        }
        if (inSingleQuote || inDoubleQuote || inTemplate) continue;
        if (ch === '{') depth += 1;
        if (ch === '}') {
            depth -= 1;
            if (depth === 0) return fileContent.slice(startIndex, index + 1);
        }
    }
    throw new Error(`Closing brace not found for: ${signature}`);
}

function hasCodeComments(source) {
    const lines = source.split(/\r?\n/);
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (trimmed.startsWith('//') || trimmed.startsWith('/' + '*') || trimmed.startsWith('*')) return true;
        if (line.includes('<' + '!--')) return true;
        for (const token of ['//', '/' + '*']) {
            let index = line.indexOf(token);
            while (index >= 0) {
                const before = index === 0 ? '' : line[index - 1];
                if (index === 0 || ![':', "'", '"', '`'].includes(before)) return true;
                index = line.indexOf(token, index + 1);
            }
        }
    }
    return false;
}

function hasBom(buffer) {
    return buffer.length >= 3 && buffer[0] === 0xEF && buffer[1] === 0xBB && buffer[2] === 0xBF;
}

function extractObjectKeys(source, startMarker) {
    const startIndex = source.indexOf(startMarker);
    if (startIndex === -1) return [];
    const endIndex = source.indexOf('\n};', startIndex);
    if (endIndex === -1) return [];
    const block = source.slice(startIndex, endIndex);
    const keys = [];
    for (const match of block.matchAll(/^\s{4}([A-Za-z0-9_]+):/gm)) keys.push(match[1]);
    return keys;
}

function verifySourceRules() {
    const files = [
        BACKGROUND_PATH,
        CONTENT_PATH,
        SETTINGS_STORE_PATH,
        ADVANCED_SETTINGS_PATH,
        I18N_PATH,
        ZH_LOCALE_PATH,
        fileURLToPath(import.meta.url)
    ];
    for (const filePath of files) {
        const buffer = fs.readFileSync(filePath);
        check(`no BOM ${path.basename(filePath)}`, !hasBom(buffer));
        const text = buffer.toString('utf8');
        check(`zero comments ${path.basename(filePath)}`, !hasCodeComments(text));
    }
    const mainSource = fs.readFileSync(MAIN_INDEX_PATH, 'utf8');
    check('main index has no DNR permission', !mainSource.includes('declarativeNetRequest'));
    check('main index has no static DNR rule declaration', !mainSource.includes('declarative_net_request') &&
        !mainSource.includes('loopback-port-block-rules.json'));
    check('main index keeps minimal permissions literal for hardening check', mainSource.includes('permissions: ["storage", "activeTab"]'));
    check('main index adds contextMenus permission', mainSource.includes('manifest.permissions.push("contextMenus")'));
    check('main index adds clipboardRead permission', mainSource.includes('manifest.permissions.push("clipboardRead")'));
    check('guard DNR rules file stays removed', !fs.existsSync(path.join(GUARD_DIR, 'loopback-port-block-rules.json')));
    const addedMainLines = [
        "import guardHumanTypingContent from './guard/content-human-typing.js?raw';",
        "nextSettings.humanTypingSpeed = ['fast', 'normal', 'slow'].includes(nextSettings.humanTypingSpeed)",
        "manifest.permissions.push(\"contextMenus\");",
        "manifest.permissions.push(\"clipboardRead\");",
        "js: [\"content-human-typing.js\"],"
    ];
    for (const line of addedMainLines) {
        const lineIndex = mainSource.split(/\r?\n/).findIndex(item => item.includes(line));
        check(`main index added line has no comment: ${line.slice(0, 36)}`, lineIndex >= 0 && !hasCodeComments(mainSource.split(/\r?\n/)[lineIndex]));
    }
    const contentSource = fs.readFileSync(CONTENT_PATH, 'utf8');
    check('content script has no resident MutationObserver', !contentSource.includes('MutationObserver'));
    check('content script has no resident prototype mutation', !contentSource.includes('Object.defineProperty(window') &&
        !contentSource.includes('Object.defineProperty(Function') &&
        !contentSource.includes('Function.prototype'));
    check('content script has no persistent DOM insert before message', !/^\s*document\.(?:body|documentElement)\.appendChild/m.test(contentSource));
    check('content script registers message listener', contentSource.includes('chrome.runtime.onMessage.addListener'));
    check('content script caps text length at 10000', contentSource.includes('const MAX_TEXT_LENGTH = 10000;'));
    check('content script listens for Escape only during typing', contentSource.includes("event.key === 'Escape'") &&
        contentSource.includes('window.addEventListener(\'keydown\', session.escapeHandler, true)') &&
        contentSource.includes('window.removeEventListener(\'keydown\', session.escapeHandler, true)'));
}

function verifyI18n() {
    const enSource = fs.readFileSync(I18N_PATH, 'utf8');
    const zhSource = fs.readFileSync(ZH_LOCALE_PATH, 'utf8');
    const enKeys = extractObjectKeys(enSource, 'const enTranslations = {');
    const zhKeys = extractObjectKeys(zhSource, 'window.zhCN = {');
    equalValue('i18n english key count matches chinese', enKeys.length, zhKeys.length);
    const enSet = new Set(enKeys);
    const zhSet = new Set(zhKeys);
    const missingZh = enKeys.filter(key => !zhSet.has(key));
    const missingEn = zhKeys.filter(key => !enSet.has(key));
    check('i18n symmetric keys', missingZh.length === 0 && missingEn.length === 0,
        `missingZh=${missingZh.join(',')} missingEn=${missingEn.join(',')}`);
    const humanKeys = ['humanTypingSpeedTitle', 'humanTypingSpeed_fast', 'humanTypingSpeed_normal', 'humanTypingSpeed_slow'];
    for (const key of humanKeys) {
        check(`i18n has ${key} in english and chinese`, enSet.has(key) && zhSet.has(key));
    }
    const humanEnKeys = enKeys.filter(key => key.startsWith('humanTyping'));
    const humanZhKeys = zhKeys.filter(key => key.startsWith('humanTyping'));
    equalValue('i18n humanTyping key count', humanEnKeys.length, humanKeys.length);
    equalValue('i18n humanTyping keys symmetric', humanZhKeys.join(','), humanEnKeys.join(','));
    const settingsStore = fs.readFileSync(SETTINGS_STORE_PATH, 'utf8');
    check('settings store defaults human typing normal', /humanTypingSpeed:\s*'normal'/.test(settingsStore));
    check('settings store normalizes human typing speed', settingsStore.includes("['fast', 'normal', 'slow'].includes(settings.humanTypingSpeed)"));
    check('settings store exposes saveHumanTypingSpeed', settingsStore.includes('async saveHumanTypingSpeed(speed)'));
    const advancedSource = fs.readFileSync(ADVANCED_SETTINGS_PATH, 'utf8');
    check('advanced settings renders human typing segmented control', advancedSource.includes("update('saveHumanTypingSpeed', speed)") &&
        advancedSource.includes("$t('humanTypingSpeedTitle')") && advancedSource.includes("$t('humanTypingSpeed_' + speed)"));
}

function verifyManifestAndConfig() {
    const mainSource = fs.readFileSync(MAIN_INDEX_PATH, 'utf8');
    const generateSource = extractFunctionSource(mainSource, 'async function generateExtension(profilePath, fingerprint, profileName, watermarkStyle, profileId, options = {})');
    const written = new Map();
    const ensureDirs = [];
    const removedPaths = [];
    const mockFs = {
        ensureDir: async dir => { ensureDirs.push(dir); },
        writeFile: async (filePath, content) => { written.set(path.basename(filePath), String(content)); },
        writeJson: async (filePath, value) => { written.set(path.basename(filePath), JSON.stringify(value)); },
        copy: async () => {},
        readdir: async () => Array.from(written.keys()),
        remove: async filePath => { removedPaths.push(filePath); },
        readJson: async () => null,
        existsSync: () => false,
        realpath: async value => value
    };
    let settingsSpeed = 'slow';
    const sandbox = {
        fs: mockFs,
        path,
        passkeyRuntimes: new Map([['profile-1', { token: 'A'.repeat(43) }]]),
        extensionOriginForPath: () => 'chrome-extension://test',
        readEncryptedPasswords: async () => [],
        DATA_PATH: path.join(os.tmpdir(), 'geekez-human-typing-config-test'),
        internalApiPort: 43123,
        readSettingsSync: () => ({ humanTypingSpeed: settingsSpeed }),
        getInjectScript: () => '',
        guardBackground: fs.readFileSync(BACKGROUND_PATH, 'utf8'),
        guardPasswordContent: 'void 0;',
        guardHumanTypingContent: fs.readFileSync(CONTENT_PATH, 'utf8'),
        guardPopupHtml: '<html></html>',
        guardPopupScript: 'void 0;',
        require: { resolve: () => path.join(os.tmpdir(), 'jsqr.js') }
    };
    const generateExtension = vm.runInNewContext(`(${generateSource})`, sandbox);
    return (async () => {
        await generateExtension(path.join(os.tmpdir(), 'profile-1'), {}, 'Test', 'off', 'profile-1');
        const manifest = JSON.parse(written.get('manifest.json'));
        const config = JSON.parse(written.get('guard-config.json'));
        check('generated manifest has exactly four permissions', Array.isArray(manifest.permissions) && manifest.permissions.length === 4,
            JSON.stringify(manifest.permissions));
        check('generated manifest keeps storage and activeTab', manifest.permissions.includes('storage') && manifest.permissions.includes('activeTab'));
        check('generated manifest adds contextMenus', manifest.permissions.includes('contextMenus'));
        check('generated manifest adds clipboardRead', manifest.permissions.includes('clipboardRead'));
        check('generated manifest has no declarativeNetRequest', !JSON.stringify(manifest).includes('declarativeNetRequest'));
        check('generated manifest has no static rule resources', !JSON.stringify(manifest).includes('declarative_net_request') &&
            !JSON.stringify(manifest).includes('loopback-port-block-rules.json'));
        const humanScript = manifest.content_scripts.find(item => Array.isArray(item.js) && item.js.includes('content-human-typing.js'));
        check('generated manifest registers human typing content script', Boolean(humanScript));
        check('human typing content script is isolated idle all frames', Boolean(humanScript) &&
            humanScript.run_at === 'document_idle' && humanScript.all_frames === true && humanScript.world === 'ISOLATED');
        check('generated extension writes human typing content script', written.has('content-human-typing.js') &&
            written.get('content-human-typing.js').includes('GEEKEZ_HUMAN_TYPING_START'));
        equalValue('generated guard config reads normalized speed from settings', config.humanTypingSpeed, 'slow');
        await generateExtension(path.join(os.tmpdir(), 'profile-1'), {}, 'Test', 'off', 'profile-1', { humanTypingSpeed: 'fast' });
        const overrideConfig = JSON.parse(written.get('guard-config.json'));
        equalValue('generated guard config accepts explicit speed override', overrideConfig.humanTypingSpeed, 'fast');
        await generateExtension(path.join(os.tmpdir(), 'profile-1'), {}, 'Test', 'off', 'profile-1', { humanTypingSpeed: 'invalid' });
        const fallbackConfig = JSON.parse(written.get('guard-config.json'));
        equalValue('generated guard config rejects invalid speed', fallbackConfig.humanTypingSpeed, 'normal');
        check('stale background cleanup preserved', removedPaths.length === 0 && ensureDirs.length === 3);

        const normalizeSource = extractFunctionSource(mainSource, 'function normalizeSettingsSnapshot(settings)');
        const normalizeSandbox = {
            normalizeUserExtensions: value => value,
            normalizeCloseBehavior: value => value,
            normalizeDefaultBookmarks: value => value,
            normalizeTagScope: value => value,
            kernelManager: { normalizeKernelEngine: value => value }
        };
        const normalizeSettingsSnapshot = vm.runInNewContext(`(${normalizeSource})`, normalizeSandbox);
        equalValue('main settings default human typing normal', normalizeSettingsSnapshot({}).humanTypingSpeed, 'normal');
        equalValue('main settings keeps fast human typing', normalizeSettingsSnapshot({ humanTypingSpeed: 'fast' }).humanTypingSpeed, 'fast');
        equalValue('main settings keeps slow human typing', normalizeSettingsSnapshot({ humanTypingSpeed: 'slow' }).humanTypingSpeed, 'slow');
        equalValue('main settings rejects invalid human typing', normalizeSettingsSnapshot({ humanTypingSpeed: 'turbo' }).humanTypingSpeed, 'normal');
        equalValue('main settings keeps watermark default off', normalizeSettingsSnapshot({}).watermarkStyle, 'off');
    })();
}

function verifyBackgroundMenu() {
    return (async () => {
        const backgroundSource = fs.readFileSync(BACKGROUND_PATH, 'utf8');
        const createdMenus = [];
        const sentMessages = [];
        const eventHandlers = new Map();
        let resolveSend;
        const sendPromise = new Promise(resolve => { resolveSend = resolve; });
        const addListener = type => ({
            addListener(handler) {
                const list = eventHandlers.get(type) || [];
                list.push(handler);
                eventHandlers.set(type, list);
            }
        });
        const chrome = {
            runtime: {
                id: 'test-extension-id',
                lastError: undefined,
                getURL: value => value,
                onMessage: addListener('runtime.onMessage'),
                onInstalled: addListener('runtime.onInstalled'),
                onStartup: addListener('runtime.onStartup')
            },
            storage: {
                local: { get: async () => ({}), set: async () => {} },
                session: { remove: async () => {} }
            },
            contextMenus: {
                removeAll(callback) { if (callback) callback(); },
                create(options, callback) {
                    createdMenus.push(options);
                    if (callback) callback();
                },
                onClicked: addListener('contextMenus.onClicked')
            },
            tabs: {
                onRemoved: addListener('tabs.onRemoved'),
                sendMessage: async (...args) => {
                    sentMessages.push(args);
                    resolveSend();
                    return { success: true };
                }
            }
        };
        const config = {
            profileId: 'profile-1',
            apiPort: 43123,
            apiToken: 'A'.repeat(43),
            passwords: [],
            snapshotRevision: 'rev-1',
            humanTypingSpeed: 'slow'
        };
        const sandbox = {
            chrome,
            console,
            URL,
            AbortSignal,
            structuredClone,
            crypto: globalThis.crypto,
            fetch: async () => ({ ok: true, json: async () => config })
        };
        vm.runInNewContext(backgroundSource, sandbox, { filename: 'background.js' });
        check('background registers one context menu', createdMenus.length === 1);
        const menu = createdMenus[0] || {};
        check('context menu id matches handler', menu.id === 'geekez_human_typing');
        check('context menu title is bilingual', menu.title === '模拟人工输入 / Paste as Human Typing');
        check('context menu restricted to editable context', Array.isArray(menu.contexts) &&
            menu.contexts.length === 1 && menu.contexts[0] === 'editable');
        const clickHandlers = eventHandlers.get('contextMenus.onClicked') || [];
        check('background listens to context menu clicks', clickHandlers.length === 1);
        clickHandlers[0]({ menuItemId: 'geekez_human_typing', frameId: 3, selectionText: 'fallback' }, { id: 77 });
        await sendPromise;
        const sent = sentMessages[0] || [];
        equalValue('menu click targets clicked tab', sent[0], 77);
        check('menu click sends human typing start message', sent[1] && sent[1].type === 'GEEKEZ_HUMAN_TYPING_START');
        equalValue('menu click uses guard config speed', sent[1] && sent[1].speed, 'slow');
        equalValue('menu click forwards selection fallback text', sent[1] && sent[1].fallbackText, 'fallback');
        equalValue('menu click targets clicked frame', sent[2] && sent[2].frameId, 3);
        const otherMenu = (eventHandlers.get('contextMenus.onClicked') || [])[0];
        otherMenu({ menuItemId: 'other-menu' }, { id: 78 });
        await new Promise(resolve => setImmediate(resolve));
        equalValue('unrelated menu click is ignored', sentMessages.length, 1);
    })();
}

function createContentMock() {
    const windowListeners = new Map();
    const timers = new Map();
    let nextTimerId = 1;
    let timerMode = 'auto';
    const delayLog = [];
    const nodeEvents = [];
    let clipboardText = '';
    let clipboardError = null;
    let messageListener = null;

    class FakeEvent {
        constructor(type, init = {}) {
            this.type = type;
            Object.assign(this, init);
            this.defaultPrevented = false;
            this.propagationStopped = false;
        }
        preventDefault() { this.defaultPrevented = true; }
        stopPropagation() { this.propagationStopped = true; }
    }

    class FakeInputEvent extends FakeEvent {}
    class FakeKeyboardEvent extends FakeEvent {}

    class FakeNode {
        constructor(tagName = 'div') {
            this.nodeType = 1;
            this.tagName = String(tagName).toUpperCase();
            this.parentNode = null;
            this.children = [];
            this.style = {};
            this.attributes = {};
            this.isConnected = true;
            this.isContentEditable = false;
            this.listeners = new Map();
            this.textContent = '';
            this.innerHTML = '';
        }
        appendChild(child) {
            if (child.parentNode) child.parentNode.removeChild(child);
            child.parentNode = this;
            this.children.push(child);
            return child;
        }
        removeChild(child) {
            const index = this.children.indexOf(child);
            if (index >= 0) this.children.splice(index, 1);
            child.parentNode = null;
            return child;
        }
        setAttribute(name, value) { this.attributes[name] = String(value); }
        getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null; }
        contains(node) {
            if (node === this) return true;
            let current = node;
            while (current) {
                if (current === this) return true;
                current = current.parentNode;
            }
            return false;
        }
        closest(selector) {
            if (selector !== '[contenteditable]') return null;
            let current = this;
            while (current) {
                if (current.isContentEditable || current.getAttribute('contenteditable') === 'true') return current;
                current = current.parentNode;
            }
            return null;
        }
        focus() { document.activeElement = this; }
        addEventListener(type, handler) {
            const list = this.listeners.get(type) || [];
            list.push(handler);
            this.listeners.set(type, list);
        }
        removeEventListener(type, handler) {
            const list = this.listeners.get(type) || [];
            this.listeners.set(type, list.filter(item => item !== handler));
        }
        dispatchEvent(event) {
            event.target = this;
            const record = { target: this, type: event.type, key: event.key, data: event.data, inputType: event.inputType };
            nodeEvents.push(record);
            const list = this.listeners.get(event.type) || [];
            for (const handler of list) handler.call(this, event);
            return !event.defaultPrevented;
        }
    }

    class FakeHTMLInputElement extends FakeNode {
        constructor() {
            super('input');
            this.type = 'text';
            this.disabled = false;
            this.readOnly = false;
            this.maxLength = -1;
            this._value = '';
            this.selectionStart = 0;
            this.selectionEnd = 0;
        }
        setSelectionRange(start, end) {
            this.selectionStart = start;
            this.selectionEnd = end;
        }
    }
    Object.defineProperty(FakeHTMLInputElement.prototype, 'value', {
        configurable: true,
        enumerable: true,
        get() { return this._value; },
        set(value) {
            this._value = String(value);
            this.selectionStart = this._value.length;
            this.selectionEnd = this._value.length;
        }
    });

    class FakeHTMLTextAreaElement extends FakeNode {
        constructor() {
            super('textarea');
            this.disabled = false;
            this.readOnly = false;
            this.maxLength = -1;
            this._value = '';
            this.selectionStart = 0;
            this.selectionEnd = 0;
        }
        setSelectionRange(start, end) {
            this.selectionStart = start;
            this.selectionEnd = end;
        }
    }
    Object.defineProperty(FakeHTMLTextAreaElement.prototype, 'value', {
        configurable: true,
        enumerable: true,
        get() { return this._value; },
        set(value) {
            this._value = String(value);
            this.selectionStart = this._value.length;
            this.selectionEnd = this._value.length;
        }
    });

    const selection = {
        anchorNode: null,
        rangeCount: 0,
        getRangeAt() { return null; },
        removeAllRanges() { this.rangeCount = 0; },
        addRange() { this.rangeCount = 1; }
    };

    class FakeRange {
        cloneRange() { return new FakeRange(); }
        selectNodeContents(node) { this.node = node; }
        collapse() {}
        setStart() {}
        setStartAfter() {}
        deleteContents() {}
        insertNode() {}
    }

    function dispatchInputEvent(target, type, init) {
        const event = new FakeInputEvent(type, init);
        return target.dispatchEvent(event);
    }

    const document = {
        activeElement: null,
        body: new FakeNode('body'),
        documentElement: new FakeNode('html'),
        createElement(tagName) {
            if (tagName === 'input') return new FakeHTMLInputElement();
            if (tagName === 'textarea') return new FakeHTMLTextAreaElement();
            return new FakeNode(tagName);
        },
        createTextNode(text) {
            return { nodeType: 3, parentNode: null, parentElement: null, data: String(text), textContent: String(text), length: String(text).length };
        },
        createRange() { return new FakeRange(); },
        execCommand(command, showUI, value) {
            const target = document.activeElement;
            if (!target) return false;
            if (command === 'insertText' || command === 'insertLineBreak') {
                const character = command === 'insertLineBreak' ? '\n' : String(value === undefined ? '' : value);
                const inputType = command === 'insertLineBreak' ? 'insertLineBreak' : 'insertText';
                const before = new FakeInputEvent('beforeinput', { bubbles: true, cancelable: true, composed: true, inputType, data: character });
                if (!target.dispatchEvent(before)) return false;
                if (target instanceof FakeHTMLInputElement || target instanceof FakeHTMLTextAreaElement) {
                    const start = typeof target.selectionStart === 'number' ? target.selectionStart : target.value.length;
                    const end = typeof target.selectionEnd === 'number' ? target.selectionEnd : start;
                    const nextValue = target.value.slice(0, start) + character + target.value.slice(end);
                    const prototype = target instanceof FakeHTMLTextAreaElement ? FakeHTMLTextAreaElement.prototype : FakeHTMLInputElement.prototype;
                    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(target, nextValue);
                    const caret = start + character.length;
                    try { target.setSelectionRange(caret, caret); } catch {}
                } else {
                    target.textContent += character;
                    target.innerHTML += character;
                }
                const after = new FakeInputEvent('input', { bubbles: true, composed: true, inputType, data: character });
                target.dispatchEvent(after);
                return true;
            }
            return false;
        }
    };
    document.documentElement.appendChild(document.body);

    const window = {
        addEventListener(type, handler, capture) {
            const key = `${type}:${capture ? 'capture' : 'bubble'}`;
            const list = windowListeners.get(key) || [];
            list.push(handler);
            windowListeners.set(key, list);
        },
        removeEventListener(type, handler, capture) {
            const key = `${type}:${capture ? 'capture' : 'bubble'}`;
            const list = windowListeners.get(key) || [];
            windowListeners.set(key, list.filter(item => item !== handler));
        },
        getSelection() { return selection; }
    };

    const navigator = {
        clipboard: {
            readText: async () => {
                if (clipboardError) throw clipboardError;
                return clipboardText;
            }
        }
    };

    const chrome = {
        runtime: {
            onMessage: {
                addListener(handler) { messageListener = handler; }
            }
        }
    };

    function setTimeoutMock(handler, ms) {
        const id = nextTimerId;
        nextTimerId += 1;
        const entry = { id, handler, ms, cleared: false, ran: false };
        timers.set(id, entry);
        if (ms <= 300) delayLog.push(ms);
        if (timerMode === 'auto' && ms <= 300) {
            queueMicrotask(() => {
                if (!entry.cleared) {
                    entry.ran = true;
                    handler();
                }
            });
        }
        return id;
    }

    function clearTimeoutMock(id) {
        const entry = timers.get(id);
        if (entry) entry.cleared = true;
    }

    const sandbox = {
        window,
        document,
        navigator,
        chrome,
        HTMLInputElement: FakeHTMLInputElement,
        HTMLTextAreaElement: FakeHTMLTextAreaElement,
        KeyboardEvent: FakeKeyboardEvent,
        InputEvent: FakeInputEvent,
        Intl,
        console,
        setTimeout: setTimeoutMock,
        clearTimeout: clearTimeoutMock
    };
    vm.runInNewContext(fs.readFileSync(CONTENT_PATH, 'utf8'), sandbox, { filename: 'content-human-typing.js' });

    function sendMessage(message) {
        return new Promise((resolve, reject) => {
            if (!messageListener) {
                reject(new Error('message listener not registered'));
                return;
            }
            const returned = messageListener(message, {}, response => resolve(response));
            if (returned !== true) resolve(undefined);
        });
    }

    function emitEscape() {
        const list = windowListeners.get('keydown:capture') || [];
        const event = new FakeKeyboardEvent('keydown', { key: 'Escape', keyCode: 27 });
        for (const handler of [...list]) handler(event);
        return event;
    }

    function pendingDelayTimers() {
        return Array.from(timers.values()).filter(entry => !entry.cleared && !entry.ran && entry.ms <= 300);
    }

    function flushNextDelayTimer() {
        const entry = pendingDelayTimers().sort((a, b) => a.id - b.id)[0];
        if (!entry) return false;
        entry.ran = true;
        entry.handler();
        return true;
    }

    async function settle() {
        await new Promise(resolve => setImmediate(resolve));
        await new Promise(resolve => setImmediate(resolve));
    }

    return {
        sandbox,
        document,
        window,
        FakeHTMLInputElement,
        FakeHTMLTextAreaElement,
        FakeEvent,
        FakeKeyboardEvent,
        FakeInputEvent,
        nodeEvents,
        delayLog,
        sendMessage,
        emitEscape,
        pendingDelayTimers,
        flushNextDelayTimer,
        settle,
        setTimerMode(mode) { timerMode = mode; },
        setClipboardText(value) { clipboardText = value; clipboardError = null; },
        setClipboardError(error) { clipboardError = error; },
        keydownListenerCount() { return (windowListeners.get('keydown:capture') || []).length; }
    };
}

function createInputTarget(mock, tagName = 'input') {
    const target = tagName === 'textarea' ? new mock.FakeHTMLTextAreaElement() : new mock.FakeHTMLInputElement();
    mock.document.body.appendChild(target);
    mock.document.activeElement = target;
    return target;
}

async function verifyUnitContentBehavior() {
    const fastEnv = createContentMock();
    fastEnv.setClipboardText('a'.repeat(120));
    const fastTarget = createInputTarget(fastEnv);
    const fastResult = await fastEnv.sendMessage({ type: 'GEEKEZ_HUMAN_TYPING_START', speed: 'fast' });
    check('fast speed typing completes', fastResult && fastResult.success === true && fastResult.typed === 120);
    const fastDelays = fastEnv.delayLog.slice();
    equalValue('fast speed delay sample count', fastDelays.length, 120);
    check('fast speed delays within 25-65 ms', fastDelays.every(value => value >= 25 && value <= 65));
    check('fast speed delays are jittered', new Set(fastDelays).size > 5);
    equalValue('fast speed target value matches', fastTarget.value, 'a'.repeat(120));
    equalValue('fast speed clears escape listener', fastEnv.keydownListenerCount(), 0);

    const normalEnv = createContentMock();
    const normalText = 'a' + ' '.repeat(20) + ',' + '\n' + '!'.repeat(10) + 'b';
    normalEnv.setClipboardText(normalText);
    const normalTarget = createInputTarget(normalEnv, 'textarea');
    const normalResult = await normalEnv.sendMessage({ type: 'GEEKEZ_HUMAN_TYPING_START', speed: 'normal' });
    check('normal speed typing completes', normalResult && normalResult.success === true && normalResult.typed === normalText.length);
    const normalDelays = normalEnv.delayLog.slice();
    equalValue('normal speed delay sample count', normalDelays.length, normalText.length);
    check('normal base delays within 50-125 ms', normalDelays[0] >= 50 && normalDelays[0] <= 125 &&
        normalDelays[normalDelays.length - 1] >= 50 && normalDelays[normalDelays.length - 1] <= 125);
    const pauseDelays = normalDelays.slice(1, -1);
    check('normal space punctuation newline delays within 90-235 ms', pauseDelays.every(value => value >= 90 && value <= 235));
    check('normal space punctuation newline adds extra pause beyond base max', pauseDelays.some(value => value > 125));
    check('normal speed delays are jittered', new Set(normalDelays).size > 5);
    equalValue('normal speed target value matches', normalTarget.value, normalText);

    const slowEnv = createContentMock();
    slowEnv.setClipboardText('b'.repeat(120));
    createInputTarget(slowEnv);
    const slowResult = await slowEnv.sendMessage({ type: 'GEEKEZ_HUMAN_TYPING_START', speed: 'slow' });
    check('slow speed typing completes', slowResult && slowResult.success === true && slowResult.typed === 120);
    const slowDelays = slowEnv.delayLog.slice();
    equalValue('slow speed delay sample count', slowDelays.length, 120);
    check('slow speed delays within 90-190 ms', slowDelays.every(value => value >= 90 && value <= 190));
    check('slow speed delays are jittered', new Set(slowDelays).size > 5);

    const escapeEnv = createContentMock();
    escapeEnv.setTimerMode('manual');
    escapeEnv.setClipboardText('abcdef');
    const escapeTarget = createInputTarget(escapeEnv);
    const escapePromise = escapeEnv.sendMessage({ type: 'GEEKEZ_HUMAN_TYPING_START', speed: 'slow' });
    await escapeEnv.settle();
    check('manual mode schedules first character delay', escapeEnv.pendingDelayTimers().length === 1);
    escapeEnv.flushNextDelayTimer();
    await escapeEnv.settle();
    equalValue('first character typed before escape', escapeTarget.value, 'a');
    const escapeEvent = escapeEnv.emitEscape();
    const escapeResult = await escapePromise;
    check('Escape interrupts active typing', escapeResult && escapeResult.cancelled === true && escapeResult.success === false);
    equalValue('Escape keeps only characters typed before interrupt', escapeTarget.value, 'a');
    check('Escape event is cancelled in capture phase', escapeEvent.defaultPrevented === true && escapeEvent.propagationStopped === true);
    equalValue('Escape removes capture listener', escapeEnv.keydownListenerCount(), 0);
    equalValue('Escape clears pending delay timers', escapeEnv.pendingDelayTimers().length, 0);

    const reentryEnv = createContentMock();
    reentryEnv.setTimerMode('manual');
    reentryEnv.setClipboardText('abcdef');
    const reentryTarget = createInputTarget(reentryEnv);
    const firstPromise = reentryEnv.sendMessage({ type: 'GEEKEZ_HUMAN_TYPING_START', speed: 'slow' });
    await reentryEnv.settle();
    check('reentry first typing scheduled', reentryEnv.pendingDelayTimers().length === 1);
    const secondResult = await reentryEnv.sendMessage({ type: 'GEEKEZ_HUMAN_TYPING_START', speed: 'fast' });
    check('reentry second trigger rejected as busy', secondResult && secondResult.busy === true && secondResult.success === false);
    reentryEnv.flushNextDelayTimer();
    await reentryEnv.settle();
    equalValue('reentry did not duplicate characters', reentryTarget.value, 'a');
    reentryEnv.emitEscape();
    const firstResult = await firstPromise;
    check('reentry first session still cancels cleanly', firstResult && firstResult.cancelled === true);
    equalValue('reentry final value stays single stream', reentryTarget.value, 'a');
    equalValue('reentry releases active session', reentryEnv.keydownListenerCount(), 0);

    const truncateEnv = createContentMock();
    truncateEnv.setClipboardText('x'.repeat(10005));
    const truncateTarget = createInputTarget(truncateEnv);
    const truncateResult = await truncateEnv.sendMessage({ type: 'GEEKEZ_HUMAN_TYPING_START', speed: 'fast' });
    check('long text is truncated to 10000 characters', truncateResult && truncateResult.success === true &&
        truncateResult.typed === 10000 && truncateResult.truncated === true);
    equalValue('truncated target length is 10000', truncateTarget.value.length, 10000);
    equalValue('truncated delay count is 10000', truncateEnv.delayLog.length, 10000);

    const fallbackEnv = createContentMock();
    fallbackEnv.setClipboardText('ab');
    const fallbackTarget = createInputTarget(fallbackEnv);
    fallbackEnv.document.execCommand = () => false;
    const fallbackResult = await fallbackEnv.sendMessage({ type: 'GEEKEZ_HUMAN_TYPING_START', speed: 'fast' });
    check('native setter fallback completes', fallbackResult && fallbackResult.success === true && fallbackResult.typed === 2);
    equalValue('native setter fallback updates value', fallbackTarget.value, 'ab');
    const fallbackTypes = fallbackEnv.nodeEvents.filter(event => event.target === fallbackTarget).map(event => event.type);
    check('native setter fallback emits keydown beforeinput input keyup per char',
        fallbackTypes.join(',') === 'keydown,beforeinput,input,keyup,keydown,beforeinput,input,keyup',
        fallbackTypes.join(','));
    const fallbackData = fallbackEnv.nodeEvents.filter(event => event.target === fallbackTarget && event.type === 'input').map(event => event.data);
    equalValue('native setter fallback input data per char', fallbackData.join(''), 'ab');

    const contenteditableEnv = createContentMock();
    contenteditableEnv.setClipboardText('hi');
    const richTarget = contenteditableEnv.document.createElement('div');
    richTarget.isContentEditable = true;
    richTarget.setAttribute('contenteditable', 'true');
    contenteditableEnv.document.body.appendChild(richTarget);
    contenteditableEnv.document.activeElement = richTarget;
    contenteditableEnv.sandbox.window.getSelection = () => ({
        anchorNode: richTarget,
        rangeCount: 0,
        getRangeAt: () => null,
        removeAllRanges() {},
        addRange() {}
    });
    const richResult = await contenteditableEnv.sendMessage({ type: 'GEEKEZ_HUMAN_TYPING_START', speed: 'fast' });
    check('contenteditable mock path completes', richResult && richResult.success === true && richResult.typed === 2);
    equalValue('contenteditable mock path receives text', richTarget.textContent, 'hi');

    const emptyEnv = createContentMock();
    emptyEnv.setClipboardText('');
    createInputTarget(emptyEnv);
    const emptyResult = await emptyEnv.sendMessage({ type: 'GEEKEZ_HUMAN_TYPING_START', speed: 'fast' });
    check('empty clipboard degrades cleanly', emptyResult && emptyResult.success === false && emptyResult.reason === 'empty');
    const toast = emptyEnv.document.body.children.find(child => child.getAttribute && child.getAttribute('role') === 'status');
    check('empty clipboard shows clear notice', Boolean(toast) && toast.textContent.includes('剪贴板为空'));

    const blockedEnv = createContentMock();
    blockedEnv.setClipboardError(new Error('NotAllowedError'));
    createInputTarget(blockedEnv);
    const blockedResult = await blockedEnv.sendMessage({ type: 'GEEKEZ_HUMAN_TYPING_START', speed: 'fast' });
    check('blocked clipboard degrades cleanly', blockedResult && blockedResult.success === false &&
        blockedResult.reason === 'clipboard-unavailable');
    const blockedToast = blockedEnv.document.body.children.find(child => child.getAttribute && child.getAttribute('role') === 'status');
    check('blocked clipboard shows clear notice', Boolean(blockedToast) && blockedToast.textContent.includes('无法读取剪贴板'));

    const fallbackTextEnv = createContentMock();
    fallbackTextEnv.setClipboardError(new Error('NotAllowedError'));
    const fallbackTextTarget = createInputTarget(fallbackTextEnv);
    const fallbackTextResult = await fallbackTextEnv.sendMessage({
        type: 'GEEKEZ_HUMAN_TYPING_START',
        speed: 'fast',
        fallbackText: 'sel'
    });
    check('selection fallback text types when clipboard blocked', fallbackTextResult && fallbackTextResult.success === true &&
        fallbackTextResult.typed === 3);
    equalValue('selection fallback text value', fallbackTextTarget.value, 'sel');
}

function createTestPageHtml() {
    return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Human Typing Real Kernel Test</title>
</head>
<body>
<input id="plain" type="text">
<textarea id="area"></textarea>
<div id="rich" contenteditable="true"></div>
<input id="controlled" type="text">
<input id="ungranted" type="text">
<script>
window.__logs = {};
function attachLog(name, element) {
    const log = { keydown: [], beforeinput: [], input: [], keyup: [], inputValues: [] };
    window.__logs[name] = log;
    element.addEventListener('keydown', event => { log.keydown.push(event.key); });
    element.addEventListener('beforeinput', event => { log.beforeinput.push({ data: event.data, inputType: event.inputType }); });
    element.addEventListener('input', event => {
        log.input.push({ data: event.data, inputType: event.inputType });
        log.inputValues.push(element.value !== undefined ? element.value : element.textContent);
    });
    element.addEventListener('keyup', event => { log.keyup.push(event.key); });
    return log;
}
attachLog('plain', document.getElementById('plain'));
attachLog('area', document.getElementById('area'));
attachLog('rich', document.getElementById('rich'));
const controlled = document.getElementById('controlled');
const nativeValueDescriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
let trackedControlledValue = '';
Object.defineProperty(controlled, 'value', {
    configurable: true,
    get() { return nativeValueDescriptor.get.call(this); },
    set(value) {
        trackedControlledValue = String(value);
        nativeValueDescriptor.set.call(this, value);
    }
});
window.__logs.controlledModel = [];
attachLog('controlled', controlled);
attachLog('ungranted', document.getElementById('ungranted'));
controlled.addEventListener('input', () => {
    if (trackedControlledValue !== controlled.value) {
        trackedControlledValue = controlled.value;
        window.__logs.controlledModel.push(trackedControlledValue);
    }
});
window.__baseline = {};
document.addEventListener('DOMContentLoaded', () => {
    window.__baseline = {
        html: document.documentElement.outerHTML,
        windowKeys: Object.getOwnPropertyNames(window).sort(),
        functionToString: Function.prototype.toString.toString(),
        inputProto: Object.getOwnPropertyNames(HTMLInputElement.prototype).sort(),
        styleSheets: document.styleSheets.length
    };
});
</script>
</body>
</html>`;
}

class CdpClient {
    constructor(url) {
        this.url = url;
        this.nextId = 1;
        this.pending = new Map();
        this.listeners = new Map();
        this.closed = false;
    }
    async open() {
        this.ws = new WebSocket(this.url);
        await new Promise((resolve, reject) => {
            this.ws.addEventListener('open', () => resolve(), { once: true });
            this.ws.addEventListener('error', () => reject(new Error('CDP WebSocket connection failed')), { once: true });
        });
        this.ws.addEventListener('error', () => {
            this.rejectPending(new Error('CDP WebSocket error'));
        });
        this.ws.addEventListener('close', () => {
            this.closed = true;
            this.rejectPending(new Error('CDP WebSocket closed'));
        });
        this.ws.addEventListener('message', event => {
            try {
                const text = typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString('utf8');
                const data = JSON.parse(text);
                if (data.id && this.pending.has(data.id)) {
                    const entry = this.pending.get(data.id);
                    this.pending.delete(data.id);
                    if (data.error) entry.reject(new Error(data.error.message || 'CDP command failed'));
                    else entry.resolve(data.result);
                    return;
                }
                if (data.method) {
                    const handlers = this.listeners.get(data.method) || [];
                    for (const handler of handlers) {
                        try {
                            handler(data.params);
                        } catch {}
                    }
                }
            } catch {}
        });
    }
    rejectPending(error) {
        for (const [id, entry] of this.pending) {
            this.pending.delete(id);
            entry.reject(error);
        }
    }
    send(method, params = {}, sessionId) {
        if (this.closed || !this.ws || this.ws.readyState !== 1) {
            return Promise.reject(new Error('CDP WebSocket is not open'));
        }
        const id = this.nextId;
        this.nextId += 1;
        const pendingPromise = new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            const payload = { id, method, params };
            if (sessionId) payload.sessionId = sessionId;
            try {
                this.ws.send(JSON.stringify(payload));
            } catch (error) {
                this.pending.delete(id);
                reject(error);
            }
        });
        pendingPromise.catch(() => {});
        return pendingPromise;
    }
    on(method, handler) {
        const list = this.listeners.get(method) || [];
        list.push(handler);
        this.listeners.set(method, list);
    }
    close() {
        this.closed = true;
        this.rejectPending(new Error('CDP client closed'));
        try { this.ws.close(); } catch {}
    }
}

function getFreePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            const port = address.port;
            server.close(() => resolve(port));
        });
    });
}

async function waitForDebugger(port, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const response = await fetch(`http://127.0.0.1:${port}/json/version`);
            if (response.ok) return await response.json();
        } catch {}
        await new Promise(resolve => setTimeout(resolve, 120));
    }
    throw new Error('Chrome remote debugging endpoint did not become ready');
}

async function waitForTarget(cdp, predicate, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const result = await cdp.send('Target.getTargets');
            const target = (result.targetInfos || []).find(predicate);
            if (target) return target;
        } catch {}
        await new Promise(resolve => setTimeout(resolve, 150));
    }
    throw new Error('Expected CDP target not found');
}

async function evaluate(cdp, sessionId, expression) {
    const result = await cdp.send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true
    }, sessionId);
    if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'Runtime.evaluate failed');
    }
    return result.result ? result.result.value : undefined;
}

async function waitForPageReady(cdp, pageSession, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const ready = await evaluate(cdp, pageSession, 'document.readyState === "complete" && Boolean(window.__baseline && Array.isArray(window.__baseline.windowKeys))');
            if (ready === true) return;
        } catch {}
        await new Promise(resolve => setTimeout(resolve, 120));
    }
    throw new Error('Test page did not finish loading');
}

async function verifyRealKernelDom() {
    if (!fs.existsSync(KERNEL_PATH)) {
        check('real kernel executable exists', false, KERNEL_PATH);
        return;
    }
    check('real kernel executable exists', true);
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'geekez-human-typing-e2e-'));
    const profileDir = path.join(tempRoot, 'profile');
    const extensionDir = path.join(tempRoot, 'extension');
    fs.mkdirSync(profileDir, { recursive: true });
    fs.mkdirSync(extensionDir, { recursive: true });
    const testHtml = createTestPageHtml();
    let server = null;
    let chromeProcess = null;
    let cdp = null;
    try {
        server = http.createServer((request, response) => {
            request.on('error', () => {});
            response.on('error', () => {});
            try {
                if (request.url === '/test.html') {
                    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
                    response.end(testHtml);
                    return;
                }
                response.writeHead(404, { 'Content-Type': 'text/plain' });
                response.end('not found');
            } catch {}
        });
        server.on('clientError', (error, socket) => {
            try { socket.destroy(); } catch {}
        });
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        const pagePort = server.address().port;
        const pageUrl = `http://127.0.0.1:${pagePort}/test.html`;

        fs.writeFileSync(path.join(extensionDir, 'background.js'), fs.readFileSync(BACKGROUND_PATH));
        fs.writeFileSync(path.join(extensionDir, 'content-human-typing.js'), fs.readFileSync(CONTENT_PATH));
        fs.writeFileSync(path.join(extensionDir, 'guard-config.json'), JSON.stringify({
            profileId: 'e2e-profile',
            apiPort: 43123,
            apiToken: 'A'.repeat(43),
            passwords: [],
            snapshotRevision: 'e2e-revision',
            humanTypingSpeed: 'fast'
        }));
        fs.writeFileSync(path.join(extensionDir, 'manifest.json'), JSON.stringify({
            manifest_version: 3,
            name: 'Human Typing E2E',
            version: '1.0.0',
            permissions: ['storage', 'activeTab', 'contextMenus', 'clipboardRead'],
            background: { service_worker: 'background.js' },
            content_scripts: [{
                matches: ['<all_urls>'],
                js: ['content-human-typing.js'],
                run_at: 'document_idle',
                all_frames: true,
                match_about_blank: true,
                match_origin_as_fallback: true,
                world: 'ISOLATED'
            }]
        }));

        const debugPort = await getFreePort();
        const chromeArgs = [
            '--headless=new',
            `--remote-debugging-port=${debugPort}`,
            `--user-data-dir=${profileDir}`,
            `--load-extension=${extensionDir}`,
            `--disable-extensions-except=${extensionDir}`,
            '--no-first-run',
            '--no-default-browser-check',
            '--disable-background-networking',
            '--disable-component-update',
            '--disable-sync',
            '--disable-gpu',
            '--no-sandbox',
            '--window-size=1024,768',
            pageUrl
        ];
        chromeProcess = spawn(KERNEL_PATH, chromeArgs, { stdio: 'ignore', windowsHide: true });
        chromeProcess.on('error', () => {});
        const versionInfo = await waitForDebugger(debugPort, 20000);
        cdp = new CdpClient(versionInfo.webSocketDebuggerUrl);
        await cdp.open();
        const pageTarget = await waitForTarget(cdp, target => target.type === 'page' && target.url.startsWith(`http://127.0.0.1:${pagePort}/`), 15000);
        const workerTarget = await waitForTarget(cdp, target => target.type === 'service_worker' && target.url.startsWith('chrome-extension://'), 15000);
        const pageAttach = await cdp.send('Target.attachToTarget', { targetId: pageTarget.targetId, flatten: true });
        const workerAttach = await cdp.send('Target.attachToTarget', { targetId: workerTarget.targetId, flatten: true });
        const pageSession = pageAttach.sessionId;
        const workerSession = workerAttach.sessionId;
        await waitForPageReady(cdp, pageSession, 15000);
        await new Promise(resolve => setTimeout(resolve, 900));

        const baselineCheck = await evaluate(cdp, pageSession, `(() => {
            const baseline = window.__baseline;
            const currentKeys = Object.getOwnPropertyNames(window).sort();
            const addedKeys = currentKeys.filter(key => !baseline.windowKeys.includes(key));
            const removedKeys = baseline.windowKeys.filter(key => !currentKeys.includes(key));
            const currentHtml = document.documentElement.outerHTML;
            return {
                htmlSame: currentHtml === baseline.html,
                windowKeysSame: JSON.stringify(currentKeys) === JSON.stringify(baseline.windowKeys),
                functionToStringSame: Function.prototype.toString.toString() === baseline.functionToString,
                inputProtoSame: JSON.stringify(Object.getOwnPropertyNames(HTMLInputElement.prototype).sort()) === JSON.stringify(baseline.inputProto),
                styleSheetsSame: document.styleSheets.length === baseline.styleSheets,
                hasStatusNode: Boolean(document.querySelector('[role="status"]')),
                addedKeys,
                removedKeys,
                htmlLengthBefore: baseline.html.length,
                htmlLengthAfter: currentHtml.length,
                htmlHeadBefore: baseline.html.slice(0, 160),
                htmlHeadAfter: currentHtml.slice(0, 160),
                htmlTailBefore: baseline.html.slice(-160),
                htmlTailAfter: currentHtml.slice(-160)
            };
        })()`);
        check('real kernel pre-trigger DOM unchanged', baselineCheck.htmlSame === true,
            JSON.stringify({ before: baselineCheck.htmlLengthBefore, after: baselineCheck.htmlLengthAfter, headBefore: baselineCheck.htmlHeadBefore, headAfter: baselineCheck.htmlHeadAfter, tailBefore: baselineCheck.htmlTailBefore, tailAfter: baselineCheck.htmlTailAfter }));
        check('real kernel pre-trigger window keys unchanged', baselineCheck.windowKeysSame === true,
            JSON.stringify({ added: baselineCheck.addedKeys, removed: baselineCheck.removedKeys }));
        check('real kernel pre-trigger Function.prototype.toString unchanged', baselineCheck.functionToStringSame === true);
        check('real kernel pre-trigger input prototype unchanged', baselineCheck.inputProtoSame === true);
        check('real kernel pre-trigger CSS unchanged', baselineCheck.styleSheetsSame === true);
        check('real kernel pre-trigger no toast or overlay node', baselineCheck.hasStatusNode === false);

        const triggerExtensionTyping = async (targetId, speed = 'fast') => {
            await evaluate(cdp, pageSession, `document.getElementById(${JSON.stringify(targetId)}).focus()`);
            const expression = `(async () => {
                const activeTabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
                const allTabs = activeTabs.length ? activeTabs : await chrome.tabs.query({});
                const tab = allTabs.find(item => typeof item.id === 'number');
                if (!tab) return { success: false, reason: 'tab-not-found', tabs: allTabs.length };
                return await chrome.tabs.sendMessage(tab.id, {
                    type: 'GEEKEZ_HUMAN_TYPING_START',
                    speed: ${JSON.stringify(speed)}
                }, { frameId: 0 });
            })()`;
            return await evaluate(cdp, workerSession, expression);
        };

        const ungrantedText = 'DefaultPrompt_42!';
        const copySeedResult = await cdp.send('Runtime.evaluate', {
            expression: `(() => {
                const box = document.createElement('textarea');
                box.value = ${JSON.stringify(ungrantedText)};
                document.body.appendChild(box);
                box.focus();
                box.select();
                const ok = document.execCommand('copy');
                box.remove();
                return ok ? 'ok' : 'copy-failed';
            })()`,
            userGesture: true,
            returnByValue: true
        }, pageSession);
        equalValue('ungranted test seeds clipboard via user gesture copy without grantPermissions', copySeedResult?.result?.value, 'ok');
        const defaultPermState = await evaluate(cdp, pageSession, `(async () => {
            const status = await navigator.permissions.query({ name: 'clipboard-read' });
            let pageReadBlocked = false;
            try {
                await navigator.clipboard.readText();
            } catch (error) {
                pageReadBlocked = true;
            }
            return { state: status.state, pageReadBlocked };
        })()`);
        check('ungranted page does not hold granted clipboard-read permission',
            defaultPermState.state === 'prompt' || defaultPermState.state === 'denied',
            `state=${defaultPermState.state}`);
        check('ungranted page direct navigator.clipboard.readText is blocked', defaultPermState.pageReadBlocked === true);
        const ungrantedResult = await triggerExtensionTyping('ungranted', 'fast');
        const ungrantedValue = await evaluate(cdp, pageSession, 'document.getElementById("ungranted").value');
        const ungrantedLog = await evaluate(cdp, pageSession, 'window.__logs.ungranted');
        check('real kernel ungranted default-permission typing succeeds via extension clipboardRead',
            ungrantedResult && ungrantedResult.success === true && ungrantedResult.typed === ungrantedText.length,
            JSON.stringify(ungrantedResult));
        equalValue('real kernel ungranted final value matches clipboard', ungrantedValue, ungrantedText);
        equalValue('real kernel ungranted keydown count matches characters', ungrantedLog.keydown.length, ungrantedText.length);

        const sendTyping = async (targetId, text, speed = 'fast') => {
            const clipboardWrite = await evaluate(cdp, pageSession, `(async () => {
                try {
                    await navigator.clipboard.writeText(${JSON.stringify(text)});
                    return 'ok';
                } catch (error) {
                    return String(error && error.name ? error.name : error);
                }
            })()`);
            if (clipboardWrite !== 'ok') throw new Error(`clipboard write failed: ${clipboardWrite}`);
            return await triggerExtensionTyping(targetId, speed);
        };

        await cdp.send('Browser.grantPermissions', {
            origin: `http://127.0.0.1:${pagePort}`,
            permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite']
        });
        const plainText = 'Hello, 世界! 123';
        const plainResult = await sendTyping('plain', plainText);
        const plainLog = await evaluate(cdp, pageSession, 'window.__logs.plain');
        const plainValue = await evaluate(cdp, pageSession, 'document.getElementById("plain").value');
        check('real kernel input typing reports success', plainResult && plainResult.success === true && plainResult.typed === plainText.length,
            JSON.stringify(plainResult));
        equalValue('real kernel input final value', plainValue, plainText);
        equalValue('real kernel input keydown count per char', plainLog.keydown.length, plainText.length);
        equalValue('real kernel input keyup count per char', plainLog.keyup.length, plainText.length);
        equalValue('real kernel input beforeinput count per char', plainLog.beforeinput.length, plainText.length);
        equalValue('real kernel input input event count per char', plainLog.input.length, plainText.length);
        check('real kernel input receives incremental values', plainLog.inputValues.length === plainText.length &&
            plainLog.inputValues.every((value, index) => value === plainText.slice(0, index + 1)));
        check('real kernel input keydown keys match characters', plainLog.keydown.join('') === plainText);
        check('real kernel input input data matches characters', plainLog.input.map(item => item.data).join('') === plainText);

        const areaText = 'line1\nline2';
        const areaResult = await sendTyping('area', areaText);
        const areaLog = await evaluate(cdp, pageSession, 'window.__logs.area');
        const areaValue = await evaluate(cdp, pageSession, 'document.getElementById("area").value');
        check('real kernel textarea typing reports success', areaResult && areaResult.success === true && areaResult.typed === areaText.length);
        equalValue('real kernel textarea final value', areaValue, areaText);
        equalValue('real kernel textarea keydown count per char', areaLog.keydown.length, areaText.length);
        equalValue('real kernel textarea keyup count per char', areaLog.keyup.length, areaText.length);
        equalValue('real kernel textarea beforeinput count per char', areaLog.beforeinput.length, areaText.length);
        equalValue('real kernel textarea input event count per char', areaLog.input.length, areaText.length);
        check('real kernel textarea receives incremental values', areaLog.inputValues.length === areaText.length &&
            areaLog.inputValues.every((value, index) => value === areaText.slice(0, index + 1)));
        check('real kernel textarea sends Enter key for newline', areaLog.keydown.includes('Enter') && areaLog.keyup.includes('Enter'));

        const richText = 'Editable 文本';
        const richResult = await sendTyping('rich', richText);
        const richLog = await evaluate(cdp, pageSession, 'window.__logs.rich');
        const richValue = await evaluate(cdp, pageSession, 'document.getElementById("rich").textContent');
        check('real kernel contenteditable typing reports success', richResult && richResult.success === true && richResult.typed === richText.length);
        equalValue('real kernel contenteditable final text', richValue, richText);
        equalValue('real kernel contenteditable keydown count per char', richLog.keydown.length, richText.length);
        equalValue('real kernel contenteditable keyup count per char', richLog.keyup.length, richText.length);
        equalValue('real kernel contenteditable beforeinput count per char', richLog.beforeinput.length, richText.length);
        equalValue('real kernel contenteditable input event count per char', richLog.input.length, richText.length);
        const normalizedRichValues = richLog.inputValues.map(value => value.replace(/\u00a0/g, ' '));
        check('real kernel contenteditable receives incremental text', normalizedRichValues.length === richText.length &&
            normalizedRichValues.every((value, index) => value === richText.slice(0, index + 1)),
            JSON.stringify({ expectedLength: richText.length, values: richLog.inputValues }));

        const controlledText = 'abc123';
        const controlledResult = await sendTyping('controlled', controlledText);
        const controlledLog = await evaluate(cdp, pageSession, 'window.__logs.controlled');
        const controlledModel = await evaluate(cdp, pageSession, 'window.__logs.controlledModel');
        const controlledValue = await evaluate(cdp, pageSession, 'document.getElementById("controlled").value');
        check('real kernel controlled input typing reports success', controlledResult && controlledResult.success === true &&
            controlledResult.typed === controlledText.length);
        equalValue('real kernel controlled input final value', controlledValue, controlledText);
        equalValue('real kernel controlled input event count per char', controlledLog.input.length, controlledText.length);
        check('real kernel controlled input listener syncs every character', controlledModel.length === controlledText.length &&
            controlledModel.every((value, index) => value === controlledText.slice(0, index + 1)));
        check('real kernel controlled input beforeinput count per char', controlledLog.beforeinput.length === controlledText.length);
        check('real kernel controlled input keydown and keyup per char', controlledLog.keydown.length === controlledText.length &&
            controlledLog.keyup.length === controlledText.length);
    } finally {
        if (cdp) cdp.close();
        if (chromeProcess) {
            if (process.platform === 'win32') {
                spawnSync('taskkill', ['/PID', String(chromeProcess.pid), '/T', '/F'], { stdio: 'ignore' });
            } else {
                try { chromeProcess.kill('SIGKILL'); } catch {}
            }
        }
        if (server) await new Promise(resolve => server.close(resolve));
        await new Promise(resolve => setTimeout(resolve, 400));
        fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
        check('real kernel temporary directory cleaned', !fs.existsSync(tempRoot));
    }
}

async function main() {
    verifySourceRules();
    verifyI18n();
    await verifyManifestAndConfig();
    await verifyBackgroundMenu();
    await verifyUnitContentBehavior();
    await verifyRealKernelDom();
    console.log(JSON.stringify({ ok: failed === 0, passed, failed, failures }, null, 2));
    if (failed > 0) process.exitCode = 1;
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
