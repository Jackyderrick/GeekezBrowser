import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, '..');
const filePaths = {
    proxyModal: path.join(rootDir, 'src/renderer/src/components/ProxyModal.vue'),
    settingsModal: path.join(rootDir, 'src/renderer/src/components/SettingsModal.vue'),
    advancedSettings: path.join(rootDir, 'src/renderer/src/components/AdvancedSettings.vue'),
    confirmModal: path.join(rootDir, 'src/renderer/src/components/ConfirmModal.vue'),
    i18n: path.join(rootDir, 'src/renderer/i18n.js'),
    zhLocale: path.join(rootDir, 'src/renderer/locales/zh-CN.js'),
    settingsStore: path.join(rootDir, 'src/renderer/src/store/useSettingsStore.js'),
    selfTest: fileURLToPath(import.meta.url)
};

let passCount = 0;
let failCount = 0;

function check(condition, label, detail = '') {
    passCount += 1;
    if (condition) {
        console.log(`PASS | ${label}`);
        return;
    }
    failCount += 1;
    console.log(`FAIL | ${label}${detail ? ` | ${detail}` : ''}`);
}

function hasBom(buffer) {
    return buffer.length >= 3 && buffer[0] === 0xEF && buffer[1] === 0xBB && buffer[2] === 0xBF;
}

function hasCjk(text) {
    return /[\u4e00-\u9fff]/.test(text);
}

function collectKeys(objectBlock) {
    const keys = [];
    const pattern = /^\s{4}([A-Za-z0-9_]+):/gm;
    for (const match of objectBlock.matchAll(pattern)) {
        keys.push(match[1]);
    }
    return keys;
}

function extractObjectBlock(source, startMarker) {
    const startIndex = source.indexOf(startMarker);
    if (startIndex === -1) return '';
    const endIndex = source.indexOf('\n};', startIndex);
    if (endIndex === -1) return '';
    return source.slice(startIndex, endIndex);
}

function countMatches(text, pattern) {
    const matches = text.match(pattern);
    return matches ? matches.length : 0;
}

const buffers = new Map();
const texts = new Map();

for (const [name, targetPath] of Object.entries(filePaths)) {
    const buffer = await fs.readFile(targetPath);
    buffers.set(name, buffer);
    texts.set(name, buffer.toString('utf8'));
}

const proxyModal = texts.get('proxyModal');
const settingsModal = texts.get('settingsModal');
const advancedSettings = texts.get('advancedSettings');
const confirmModal = texts.get('confirmModal');
const i18nSource = texts.get('i18n');
const zhSource = texts.get('zhLocale');
const settingsStoreSource = texts.get('settingsStore');
const selfSource = texts.get('selfTest');
const componentTexts = [proxyModal, settingsModal, advancedSettings, confirmModal];

const encodingTargets = ['proxyModal', 'settingsModal', 'advancedSettings', 'confirmModal', 'i18n', 'zhLocale', 'selfTest'];
for (const name of encodingTargets) {
    check(!hasBom(buffers.get(name)), `no-bom:${name}`);
    const text = texts.get(name);
    check(!text.includes('\uFFFD'), `valid-utf8:${name}`);
}

const commentLinePattern = /^\s*(?:\/\/|\/\*|\*\/)/;
for (const name of ['proxyModal', 'settingsModal', 'advancedSettings', 'confirmModal', 'selfTest']) {
    const text = texts.get(name);
    const lines = text.split(/\r?\n/);
    const commentLines = lines.filter(line => commentLinePattern.test(line));
    const hasHtmlComment = name !== 'selfTest' && text.includes('<' + '!--');
    check(commentLines.length === 0 && !hasHtmlComment, `zero-comments:${name}`, `lineCount=${commentLines.length} html=${hasHtmlComment}`);
}

for (const name of ['i18n', 'zhLocale']) {
    const text = texts.get(name);
    const appendIndex = text.indexOf('proxyModalUxManualFallback:');
    const appendedText = appendIndex === -1 ? '' : text.slice(text.lastIndexOf('\n', appendIndex));
    const appendedCommentLines = appendedText.split(/\r?\n/).filter(line => commentLinePattern.test(line));
    check(appendIndex > 0 && appendedCommentLines.length === 0, `zero-new-comments:${name}`, `lineCount=${appendedCommentLines.length}`);
}

for (const [name, text] of [['proxyModal', proxyModal], ['settingsModal', settingsModal], ['advancedSettings', advancedSettings], ['confirmModal', confirmModal]]) {
    check(!hasCjk(text), `zero-hardcoded-cjk:${name}`);
}

for (const [name, text] of [['proxyModal', proxyModal], ['settingsModal', settingsModal], ['advancedSettings', advancedSettings], ['confirmModal', confirmModal]]) {
    check(!/\sstyle="[^"]*"/.test(text), `zero-static-inline-style:${name}`);
    check(!/#[0-9a-fA-F]{3,8}\b/.test(text), `zero-hardcoded-hex-color:${name}`);
    check(!/rgba?\(/.test(text), `zero-hardcoded-rgb-color:${name}`);
}

for (const [name, text] of [['proxyModal', proxyModal], ['settingsModal', settingsModal], ['advancedSettings', advancedSettings], ['confirmModal', confirmModal]]) {
    check(!/min\(88vw|max-width:\s*800px|width:\s*90%|height:\s*85vh/.test(text), `zero-legacy-modal-size:${name}`);
}

check(!/#27ae60|#f39c12|#e74c3c/i.test(proxyModal), 'proxyModal:no-hardcoded-latency-colors');
check(!/rgba\(0,\s*0,\s*0,\s*0\.1\)|rgba\(0,\s*0,\s*0,\s*0\.05\)/.test(proxyModal), 'proxyModal:no-legacy-overlay-colors');
check(!/Successfully added|No valid proxy nodes found|Paste links here|No Nodes found|代理链接不能为空/.test(proxyModal), 'proxyModal:no-legacy-hardcoded-prompts');
check(proxyModal.includes('modal-content proxy-manager-modal ui-modal-shell'), 'proxyModal:standard-shell-class');
check(proxyModal.includes('<form class="proxy-add-form"') && proxyModal.includes('@submit.prevent="handleAddSingleNode"'), 'proxyModal:single-line-add-form');
check(proxyModal.includes('v-model="newNodeUrl"') && proxyModal.includes('v-model="newNodeRemark"') && proxyModal.includes('v-model="testAfterAdd"'), 'proxyModal:single-line-form-fields');
check(proxyModal.includes('proxyModalUxTestAfterAdd') && proxyModal.includes('proxyModalUxAddButton'), 'proxyModal:single-line-form-i18n');
check(proxyModal.includes('nonEmptyLines.length !== 1') && proxyModal.includes('proxyModalUxSingleLineOnly'), 'proxyModal:single-line-validation');
check(proxyModal.includes('analyzeProxyLines') && proxyModal.includes('getProxyInvalidReasonText'), 'proxyModal:wave1-line-diagnostics');
check(proxyModal.includes('getProxyInvalidReasonText(reasonKey)') && proxyModal.includes('proxyUxBatchInvalidLine'), 'proxyModal:single-line-invalid-reason');
check(proxyModal.includes('proxyStore.batchValidationReport') && proxyModal.includes('invalidLines'), 'proxyModal:batch-line-report');
check(proxyModal.includes('formatBatchInvalidItem') && proxyModal.includes('proxyModalUxBatchInvalidItem'), 'proxyModal:batch-invalid-per-line-render');
check(proxyModal.includes('maskProxyLinePreview') && proxyModal.includes('proxy-batch-invalid-item'), 'proxyModal:batch-invalid-preview-masking');
check(proxyModal.includes('proxyModalUxBatchSubmit') && proxyModal.includes('proxy-batch-textarea'), 'proxyModal:batch-entry-kept');
check(proxyModal.includes('sanitizeDiagnosticText'), 'proxyModal:failure-reason-sanitized');
check(proxyModal.includes('proxyModalUxCopyFailure') && proxyModal.includes('copyFailureReason'), 'proxyModal:copy-failure-reason-button');
check(proxyModal.includes('navigator.clipboard') && proxyModal.includes('proxyModalUxCopied'), 'proxyModal:clipboard-copy-feedback');
check(proxyModal.includes("class=\"proxy-node-failure\"") && proxyModal.includes('getFailureSummary'), 'proxyModal:failure-reason-visible-inline');
check(proxyModal.includes('latency-success') && proxyModal.includes('latency-warning') && proxyModal.includes('latency-danger') && proxyModal.includes('latency-testing'), 'proxyModal:semantic-latency-classes');
check(proxyModal.includes('var(--success-soft)') && proxyModal.includes('var(--warning-soft)') && proxyModal.includes('var(--danger-soft)') && proxyModal.includes('var(--accent-soft)'), 'proxyModal:latency-token-colors');
check(proxyModal.includes('proxyStore.lastAutoSwitchNotice') && proxyModal.includes('proxy-auto-switch-notice') && proxyModal.includes('dismissAutoSwitchNotice'), 'proxyModal:auto-switch-notice-bar');
check(proxyModal.includes('proxyModalUxEmptyTitle') && proxyModal.includes('proxyModalUxEmptyGuide') && proxyModal.includes('proxy-empty-state'), 'proxyModal:empty-state-guide');
check(proxyModal.includes('proxyModalUxNodeFallback') && proxyModal.includes('proxyModalUxManualFallback') && proxyModal.includes('proxyModalUxSubFallback'), 'proxyModal:fallback-copy-localized');
check(proxyModal.includes('proxyModalUxEditTitle') && proxyModal.includes('proxyModalUxEditLinkPlaceholder') && proxyModal.includes('proxyModalUxUrlRequired'), 'proxyModal:edit-dialog-localized');

check(countMatches(settingsModal, /class="modal-footer settings-footer"/g) === 1, 'settingsModal:single-unified-footer');
check(settingsModal.includes('settings-footer-hint') && settingsModal.includes('settings-footer-actions') && settingsModal.includes('settings-footer-slot'), 'settingsModal:stable-footer-layout');
check(settingsModal.includes('activeTab === \'default-bookmarks\'') && settingsModal.includes('handleSaveDefaultBookmarks') && settingsModal.includes('activeTab === \'default-passwords\'') && settingsModal.includes('handleSaveDefaultPasswords'), 'settingsModal:footer-save-actions');
check(settingsModal.includes('settings-tab-header') && settingsModal.includes('class="tab-btn settings-tab"'), 'settingsModal:compact-tab-classes');
check(settingsModal.includes('flex-wrap: nowrap') && settingsModal.includes('white-space: nowrap') && settingsModal.includes('overflow-x: auto'), 'settingsModal:compact-tab-css');
check(!settingsModal.includes('default-bookmark-actions'), 'settingsModal:no-inline-section-footer-drift');
check(settingsModal.includes('settingsUxSearchStore') && settingsModal.includes('settingsUxInstallCrx') && settingsModal.includes('settingsUxSearchPlaceholder'), 'settingsModal:extension-tab-i18n');
check(settingsModal.includes('settingsUxApplyScope') && settingsModal.includes('settingsUxScopeAll') && settingsModal.includes('settingsUxScopeSelected'), 'settingsModal:extension-scope-i18n');
check(settingsModal.includes('formatExtensionSource') && settingsModal.includes('settingsUxSource'), 'settingsModal:extension-source-i18n');
check(settingsModal.includes('settingsUxStoreSearchFailed') && settingsModal.includes('settingsUxInstallFailed') && settingsModal.includes('settingsUxSaveProfileListFailed'), 'settingsModal:extension-errors-i18n');
check(settingsModal.includes('formatExtensionSource') && settingsModal.includes('settingsFooterHint'), 'settingsModal:localized-helpers');
check(settingsModal.includes('ui-modal-shell') && settingsModal.includes('background: var(--canvas)') && settingsModal.includes('border: 1px solid var(--border)'), 'settingsModal:standard-shell');

check(confirmModal.includes('modal-content confirm-modal-content ui-modal-shell'), 'confirmModal:standard-shell-class');
check(!confirmModal.includes('min(88vw') && !confirmModal.includes('560px'), 'confirmModal:no-legacy-width');
check(!confirmModal.includes('rgba(0, 0, 0, 0.05)') && confirmModal.includes('background: var(--canvas)'), 'confirmModal:canvas-token-notes');
check(confirmModal.indexOf('handleConfirm(false)') < confirmModal.indexOf('handleConfirm(true)'), 'confirmModal:cancel-left-primary-right');
check(confirmModal.includes('event.key !== \'Escape\'') && confirmModal.includes('window.addEventListener(\'keydown\', handleKeydown, true)'), 'confirmModal:escape-cancel');
check(confirmModal.includes('window.removeEventListener(\'keydown\', handleKeydown, true)'), 'confirmModal:escape-listener-cleanup');
check(confirmModal.includes("$t('cancel')") && confirmModal.includes("$t('ok')") && !confirmModal.includes("|| 'Cancel'") && !confirmModal.includes("|| 'OK'"), 'confirmModal:localized-buttons');

check(advancedSettings.includes("watermarkStyle === mode") && advancedSettings.includes("update('saveWatermarkStyle', mode)"), 'advancedSettings:watermark-controls-preserved');
check(advancedSettings.includes('setKernelEngine') && advancedSettings.includes('downloadKernel') && advancedSettings.includes('removeKernel'), 'advancedSettings:kernel-management-preserved');
check(advancedSettings.includes('copyApiExportToken') && advancedSettings.includes('copyApiToken'), 'advancedSettings:api-token-logic-preserved');
check(advancedSettings.includes('var(--font-mono)') && advancedSettings.includes('var(--shadow-card)') && advancedSettings.includes('var(--card-bg)'), 'advancedSettings:design-token-usage');
check(settingsStoreSource.includes("watermarkStyle: 'off'"), 'settingsStore:watermark-default-off');

const enBlock = extractObjectBlock(i18nSource, 'const enTranslations = {');
const zhBlock = extractObjectBlock(zhSource, 'window.zhCN = {');
const enKeys = collectKeys(enBlock);
const zhKeys = collectKeys(zhBlock);
const enKeySet = new Set(enKeys);
const zhKeySet = new Set(zhKeys);
const proxyUxKeys = enKeys.filter(key => key.startsWith('proxyModalUx'));
const settingsUxKeys = enKeys.filter(key => key.startsWith('settingsUx'));
check(enKeys.length > 0 && zhKeys.length > 0, 'i18n:blocks-parsed', `en=${enKeys.length} zh=${zhKeys.length}`);
check(proxyUxKeys.length === new Set(proxyUxKeys).size && settingsUxKeys.length === new Set(settingsUxKeys).size, 'i18n:new-en-keys-unique');
const zhProxyUxKeys = zhKeys.filter(key => key.startsWith('proxyModalUx'));
const zhSettingsUxKeys = zhKeys.filter(key => key.startsWith('settingsUx'));
check(zhProxyUxKeys.length === new Set(zhProxyUxKeys).size && zhSettingsUxKeys.length === new Set(zhSettingsUxKeys).size, 'i18n:new-zh-keys-unique');
check(enKeys.length === zhKeys.length, 'i18n:key-count-symmetric', `en=${enKeys.length} zh=${zhKeys.length}`);
check(enKeys.every(key => zhKeySet.has(key)), 'i18n:en-keys-present-in-zh');
check(zhKeys.every(key => enKeySet.has(key)), 'i18n:zh-keys-present-in-en');
check(proxyUxKeys.length === 30, 'i18n:proxyModalUx-key-count', `count=${proxyUxKeys.length}`);
check(settingsUxKeys.length === 30, 'i18n:settingsUx-key-count', `count=${settingsUxKeys.length}`);
check(proxyUxKeys.every(key => zhKeySet.has(key)) && settingsUxKeys.every(key => zhKeySet.has(key)), 'i18n:new-keys-symmetric');

const appendStartEn = enBlock.indexOf('proxyModalUxManualFallback:');
const appendStartZh = zhBlock.indexOf('proxyModalUxManualFallback:');
check(appendStartEn > 0 && appendStartZh > 0, 'i18n:append-marker-present');
const appendedEn = enBlock.slice(appendStartEn);
const appendedZh = zhBlock.slice(appendStartZh);
check(appendedEn.startsWith('proxyModalUxManualFallback:') && appendedZh.startsWith('proxyModalUxManualFallback:'), 'i18n:keys-appended-at-tail');
check(!hasCjk(appendedEn), 'i18n:english-appended-values-no-cjk');
check(hasCjk(appendedZh), 'i18n:chinese-appended-values-localized');

const requiredKeys = [
    'proxyModalUxAddNodeTitle',
    'proxyModalUxTestAfterAdd',
    'proxyModalUxSingleLineOnly',
    'proxyModalUxBatchInvalidItem',
    'proxyModalUxCopyFailure',
    'proxyModalUxCopied',
    'proxyUxAutoSwitched',
    'proxyModalUxEmptyTitle',
    'proxyModalUxEmptyGuide',
    'settingsUxSearchStore',
    'settingsUxInstallCrx',
    'settingsUxApplyScope',
    'settingsUxSource',
    'settingsUxSaveProfileListFailed',
    'settingsUxUrlPlaceholder'
];
check(requiredKeys.every(key => enKeySet.has(key) && zhKeySet.has(key)), 'i18n:required-new-keys-present');

const referencedKeys = [];
for (const [name, text] of [['proxyModal', proxyModal], ['settingsModal', settingsModal], ['advancedSettings', advancedSettings], ['confirmModal', confirmModal]]) {
    for (const match of text.matchAll(/(?:\$t|translate)\(['"]([^'"]+)['"]\)/g)) {
        referencedKeys.push({ name, key: match[1] });
    }
    for (const match of text.matchAll(/translateWithParams\(['"]([^'"]+)['"]/g)) {
        referencedKeys.push({ name, key: match[1] });
    }
}
const missingReferencedKeys = referencedKeys.filter(item => !enKeySet.has(item.key));
check(missingReferencedKeys.length === 0, 'i18n:all-component-keys-defined', missingReferencedKeys.map(item => `${item.name}:${item.key}`).join(','));

check(!/代理链接不能为空|应用商店搜索安装|通过 CRX 安装|正在安装扩展|输入扩展名|暂无结果|安装中|全部环境|指定环境|取消全选|全选当前分组|暂无环境|来源：|应用范围/.test([proxyModal, settingsModal, advancedSettings, confirmModal].join('\n')), 'components:zero-legacy-chinese-copy');

console.log(`SUMMARY | pass=${passCount} fail=${failCount} total=${passCount + failCount}`);
console.log(`ok: ${failCount === 0}`);
process.exitCode = failCount === 0 ? 0 : 1;
