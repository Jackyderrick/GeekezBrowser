import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDirectory, '..');

let checkCount = 0;
let failureCount = 0;

const reportCheck = (passed, label, detail = '') => {
    checkCount += 1;
    if (!passed) failureCount += 1;
    console.log(`${passed ? 'PASS' : 'FAIL'} | ${label}${detail ? ` | ${detail}` : ''}`);
};

const expectEqual = (label, actualValue, expectedValue) => {
    reportCheck(
        actualValue === expectedValue,
        label,
        `expected=${JSON.stringify(expectedValue)} actual=${JSON.stringify(actualValue)}`
    );
};

const expectTrue = (label, actualValue) => {
    reportCheck(Boolean(actualValue), label, `actual=${JSON.stringify(actualValue)}`);
};

const expectFalse = (label, actualValue) => {
    reportCheck(!actualValue, label, `actual=${JSON.stringify(actualValue)}`);
};

const searchableSelectPath = 'src/renderer/src/components/SearchableSelect.vue';
const createModalPath = 'src/renderer/src/components/CreateProfileModal.vue';
const editModalPath = 'src/renderer/src/components/EditProfileModal.vue';
const i18nPath = 'src/renderer/i18n.js';
const zhCnPath = 'src/renderer/locales/zh-CN.js';

const searchableSelectSource = fs.readFileSync(path.join(projectRoot, searchableSelectPath), 'utf8');
const createModalSource = fs.readFileSync(path.join(projectRoot, createModalPath), 'utf8');
const editModalSource = fs.readFileSync(path.join(projectRoot, editModalPath), 'utf8');
const i18nSource = fs.readFileSync(path.join(projectRoot, i18nPath), 'utf8');
const zhCnSource = fs.readFileSync(path.join(projectRoot, zhCnPath), 'utf8');

const normalScriptMatch = searchableSelectSource.match(/<script>\r?\n([\s\S]*?)<\/script>/);
expectTrue('SearchableSelect exposes pure normal script block', Boolean(normalScriptMatch));
const searchableModuleUrl = `data:text/javascript;base64,${Buffer.from(normalScriptMatch ? normalScriptMatch[1] : '', 'utf8').toString('base64')}`;
const searchableModule = await import(searchableModuleUrl);

const {
    normalizeSelectQuery,
    resolveSelectOptionLabel,
    filterSelectOptions,
    moveSelectHighlight,
    resolveSelectHighlightOnOpen,
    resolveSelectKeyAction
} = searchableModule;

const messages = {
    formUxDefaultAutoIp: '自动（跟随 IP）',
    formUxDefaultNoChange: '不修改（浏览器默认）',
    formUxSelectPlaceholder: '搜索或选择',
    formUxSearchPlaceholder: '输入关键词搜索...',
    formUxNoResults: '无匹配项'
};
const translate = (key) => (Object.prototype.hasOwnProperty.call(messages, key) ? messages[key] : key);

expectEqual('SearchableSelect normalizes query case', normalizeSelectQuery('  Node-080  '), 'node-080');
expectEqual('SearchableSelect normalizes empty query', normalizeSelectQuery(null), '');

const mockOptions = Array.from({ length: 120 }, (_, index) => ({
    value: `node-${String(index + 1).padStart(3, '0')}`,
    label: `Proxy Node ${String(index + 1).padStart(3, '0')}`,
    subtitle: index === 99 ? 'needle-subtitle' : `region-${index % 5}`,
    group: index % 10 === 0 ? 'Group A' : 'Group B',
    keywords: index === 77 ? 'special-keyword' : ''
}));

const allFiltered = filterSelectOptions(mockOptions, '', translate);
expectEqual('SearchableSelect empty query returns all options', allFiltered.length, 120);
expectEqual('SearchableSelect keeps options beyond 50 on empty query', allFiltered[119].value, 'node-120');
expectEqual('SearchableSelect finds option beyond 50 by label', filterSelectOptions(mockOptions, 'Proxy Node 080', translate)[0].value, 'node-080');
expectEqual('SearchableSelect finds option beyond 50 by value', filterSelectOptions(mockOptions, 'node-119', translate)[0].value, 'node-119');
expectEqual('SearchableSelect matches subtitle text', filterSelectOptions(mockOptions, 'needle-subtitle', translate)[0].value, 'node-100');
expectEqual('SearchableSelect matches group text', filterSelectOptions(mockOptions, 'Group A', translate).length, 12);
expectEqual('SearchableSelect matches keyword field', filterSelectOptions(mockOptions, 'special-keyword', translate)[0].value, 'node-078');
expectEqual('SearchableSelect returns empty on no match', filterSelectOptions(mockOptions, 'missing-value', translate).length, 0);
expectEqual('SearchableSelect tolerates non-array options', filterSelectOptions(null, 'node', translate).length, 0);

const i18nOption = { value: 'Auto', labelKey: 'formUxDefaultAutoIp' };
expectEqual('SearchableSelect resolves labelKey through i18n', resolveSelectOptionLabel(i18nOption, translate), '自动（跟随 IP）');
expectEqual('SearchableSelect filters localized labelKey', filterSelectOptions([i18nOption], '跟随', translate).length, 1);
expectEqual('SearchableSelect falls back to label when i18n missing', resolveSelectOptionLabel({ value: 'x', label: 'Raw Label', labelKey: 'missingKey' }, translate), 'Raw Label');
expectEqual('SearchableSelect fallback label returns value', resolveSelectOptionLabel({ value: 'fallback-value' }, translate), 'fallback-value');

const downOpened = resolveSelectKeyAction({ open: false, highlightedIndex: -1, optionCount: 120, selectedIndex: -1 }, 'ArrowDown');
expectTrue('SearchableSelect ArrowDown while closed is handled', downOpened.handled);
expectTrue('SearchableSelect ArrowDown while closed opens dropdown', downOpened.open);
expectEqual('SearchableSelect ArrowDown while closed highlights first option', downOpened.highlightedIndex, 0);

const downMoved = resolveSelectKeyAction({ open: true, highlightedIndex: 0, optionCount: 120, selectedIndex: -1 }, 'ArrowDown');
expectEqual('SearchableSelect ArrowDown advances highlight', downMoved.highlightedIndex, 1);
const downWrapped = resolveSelectKeyAction({ open: true, highlightedIndex: 119, optionCount: 120, selectedIndex: -1 }, 'ArrowDown');
expectEqual('SearchableSelect ArrowDown wraps to first option', downWrapped.highlightedIndex, 0);

const upMoved = resolveSelectKeyAction({ open: true, highlightedIndex: 1, optionCount: 120, selectedIndex: -1 }, 'ArrowUp');
expectEqual('SearchableSelect ArrowUp moves highlight backward', upMoved.highlightedIndex, 0);
const upWrapped = resolveSelectKeyAction({ open: true, highlightedIndex: 0, optionCount: 120, selectedIndex: -1 }, 'ArrowUp');
expectEqual('SearchableSelect ArrowUp wraps to last option', upWrapped.highlightedIndex, 119);
const upOpened = resolveSelectKeyAction({ open: false, highlightedIndex: -1, optionCount: 120, selectedIndex: -1 }, 'ArrowUp');
expectTrue('SearchableSelect ArrowUp while closed opens dropdown', upOpened.open);
expectEqual('SearchableSelect ArrowUp while closed highlights last option', upOpened.highlightedIndex, 119);

const enterCommitted = resolveSelectKeyAction({ open: true, highlightedIndex: 79, optionCount: 120, selectedIndex: -1 }, 'Enter');
expectEqual('SearchableSelect Enter commits highlighted option', enterCommitted.commitIndex, 79);
expectFalse('SearchableSelect Enter closes dropdown after commit', enterCommitted.open);
const enterNoHighlight = resolveSelectKeyAction({ open: true, highlightedIndex: -1, optionCount: 120, selectedIndex: -1 }, 'Enter');
expectEqual('SearchableSelect Enter without highlight does not commit', enterNoHighlight.commitIndex, -1);
const enterClosed = resolveSelectKeyAction({ open: false, highlightedIndex: -1, optionCount: 120, selectedIndex: 79 }, 'Enter');
expectTrue('SearchableSelect Enter while closed opens dropdown', enterClosed.open);
expectEqual('SearchableSelect Enter while closed highlights selected option', enterClosed.highlightedIndex, 79);
const escapeOpened = resolveSelectKeyAction({ open: true, highlightedIndex: 3, optionCount: 120, selectedIndex: 0 }, 'Escape');
expectTrue('SearchableSelect Escape while open is handled', escapeOpened.handled);
expectFalse('SearchableSelect Escape closes dropdown', escapeOpened.open);
const escapeClosed = resolveSelectKeyAction({ open: false, highlightedIndex: -1, optionCount: 120, selectedIndex: 0 }, 'Escape');
expectFalse('SearchableSelect Escape while closed is not handled', escapeClosed.handled);
const otherKey = resolveSelectKeyAction({ open: true, highlightedIndex: 1, optionCount: 120, selectedIndex: 0 }, 'a');
expectFalse('SearchableSelect typing key is not intercepted', otherKey.handled);
const emptyDown = resolveSelectKeyAction({ open: false, highlightedIndex: -1, optionCount: 0, selectedIndex: -1 }, 'ArrowDown');
expectFalse('SearchableSelect ArrowDown with zero options stays closed', emptyDown.open);
expectEqual('SearchableSelect ArrowDown with zero options keeps highlight empty', emptyDown.highlightedIndex, -1);

expectEqual('SearchableSelect highlight open uses selected index when valid', resolveSelectHighlightOnOpen(5, 10), 5);
expectEqual('SearchableSelect highlight open defaults to first option', resolveSelectHighlightOnOpen(-1, 10), 0);
expectEqual('SearchableSelect highlight move returns negative for empty list', moveSelectHighlight(0, 1, 0), -1);

expectFalse('SearchableSelect source truncates no options', searchableSelectSource.includes('.slice(0, 50)'));
expectFalse('SearchableSelect source has no hardcoded auto IP label', searchableSelectSource.includes('Auto (IP Based)'));
expectTrue('SearchableSelect supports keyboard input handler', searchableSelectSource.includes('@keydown="handleKeydown"'));
expectTrue('SearchableSelect closes on outside mouse down', searchableSelectSource.includes('rootRef.value.contains(event.target)'));
expectTrue('SearchableSelect renders option subtitle', searchableSelectSource.includes('select-option-subtitle') && searchableSelectSource.includes('option.subtitle'));
expectTrue('SearchableSelect renders group headers', searchableSelectSource.includes('select-group-label') && searchableSelectSource.includes('showGroupHeader'));
expectTrue('SearchableSelect supports i18n labelKey', searchableSelectSource.includes('resolveSelectOptionLabel') && searchableSelectSource.includes('option.labelKey'));

const templateOf = (source) => source.slice(source.indexOf('<template>'), source.lastIndexOf('</template>'));
const scriptOf = (source) => source.slice(source.indexOf('<script setup>'), source.indexOf('</script>'));
const createTemplate = templateOf(createModalSource);
const editTemplate = templateOf(editModalSource);
const createScript = scriptOf(createModalSource);
const editScript = scriptOf(editModalSource);

const assertOrderedTokens = (label, source, tokens) => {
    let cursor = -1;
    let failedToken = '';
    for (const token of tokens) {
        const tokenIndex = source.indexOf(token, cursor + 1);
        if (tokenIndex < 0) {
            failedToken = token;
            break;
        }
        cursor = tokenIndex;
    }
    reportCheck(failedToken === '', label, failedToken ? `missing_or_out_of_order=${failedToken}` : '');
};

const sharedStructureOrder = [
    'data-section="environment-network"',
    'data-field="profile-name"',
    'data-field="proxy-config"',
    'data-field="startup-urls"',
    'data-section="login-cookie"',
    'data-section="fingerprint-advanced"',
    'data-subgroup="identity-region"',
    'data-field="timezone"',
    'data-field="location"',
    'data-field="language"',
    'data-subgroup="display-kernel"'
];
assertOrderedTokens('CreateProfileModal follows unified progressive order', createTemplate, sharedStructureOrder);
assertOrderedTokens('EditProfileModal follows unified progressive order', editTemplate, sharedStructureOrder);
assertOrderedTokens('EditProfileModal display subgroup keeps debug port order', editTemplate, [
    'data-subgroup="display-kernel"',
    'data-field="resolution"',
    'data-field="browser-preset"',
    'data-field="webgl-profile"',
    'data-field="debug-port"',
    'data-field="custom-args"'
]);
assertOrderedTokens('CreateProfileModal display subgroup keeps kernel order', createTemplate, [
    'data-subgroup="display-kernel"',
    'data-field="resolution"',
    'data-field="browser-preset"',
    'data-field="webgl-profile"',
    'data-field="custom-args"'
]);

const between = (source, startToken, endToken) => {
    const startIndex = source.indexOf(startToken);
    const endIndex = source.indexOf(endToken, startIndex + startToken.length);
    if (startIndex < 0 || endIndex < 0) return '';
    return source.slice(startIndex, endIndex);
};

['CreateProfileModal', 'EditProfileModal'].forEach((name) => {
    const template = name === 'CreateProfileModal' ? createTemplate : editTemplate;
    const proxySection = between(template, 'data-field="proxy-config"', 'data-field="startup-urls"');
    expectTrue(`${name} proxy section contains three mode segments`, proxySection.includes('v-for="mode in proxyModes"') && proxySection.includes('segment-button'));
    expectTrue(`${name} proxy section contains connectivity test`, proxySection.includes('data-action="test-proxy-connectivity"'));
    expectTrue(`${name} proxy section contains pre-proxy control`, proxySection.includes('data-field="pre-proxy"') && proxySection.includes('v-model="form.preProxyOverride"'));
    expectEqual(`${name} pre-proxy appears once in template`, (template.match(/form\.preProxyOverride/g) || []).length, 1);
    const advancedSection = template.slice(template.indexOf('data-section="fingerprint-advanced"'));
    expectFalse(`${name} pre-proxy is removed from fingerprint section`, advancedSection.includes('preProxyOverride'));
    const identitySection = between(template, 'data-subgroup="identity-region"', 'data-subgroup="display-kernel"');
    expectEqual(`${name} identity subgroup uses three SearchableSelect controls`, (identitySection.match(/<SearchableSelect/g) || []).length, 3);
    expectTrue(`${name} login cookie section is default collapsed`, /const loginCookieExpanded = ref\(false\);/.test(name === 'CreateProfileModal' ? createScript : editScript));
    expectTrue(`${name} fingerprint advanced section is default collapsed`, /const advancedExpanded = ref\(false\);/.test(name === 'CreateProfileModal' ? createScript : editScript));
    expectTrue(`${name} collapsed header shows live fingerprint summary`, template.includes('data-fingerprint-summary="true"') && template.includes('{{ fingerprintSummary }}'));
    const script = name === 'CreateProfileModal' ? createScript : editScript;
    expectTrue(`${name} builds fingerprint summary from selections`, script.includes('const fingerprintSummary = computed') && script.includes('formUxSummaryAuto'));
    expectTrue(`${name} uses i18n auto defaults instead of hardcoded label`, script.includes("labelKey: 'formUxDefaultAutoIp'") && script.includes("labelKey: 'formUxDefaultNoChange'"));
    expectFalse(`${name} template has no hardcoded auto IP label`, template.includes('Auto (IP Based)'));
    expectFalse(`${name} script has no hardcoded auto IP label`, script.includes('Auto (IP Based)'));
    expectTrue(`${name} startup URLs field is compact textarea`, template.includes('rows="1" class="compact-textarea single-line-textarea"'));
    expectTrue(`${name} supplementary tags and notes fold into name field`, template.includes('data-toggle="supplementary"') && between(template, 'data-field="profile-name"', 'data-field="proxy-config"').includes('form.tags') && between(template, 'data-field="profile-name"', 'data-field="proxy-config"').includes('form.notes'));
});

expectTrue('EditProfileModal title uses edit environment key', editTemplate.includes("$t('formUxEditTitle')") && !editTemplate.includes('editFingerprint'));
expectEqual('EditProfileModal Chinese title is edit environment', /formUxEditTitle:\s*"编辑环境"/.test(zhCnSource), true);
expectEqual('EditProfileModal English title is edit environment', /formUxEditTitle:\s*"Edit Environment"/.test(i18nSource), true);

expectTrue('CreateProfileModal keeps create and launch primary action', createTemplate.includes('data-action="create-primary"'));
expectTrue('CreateProfileModal keeps create and launch label key', createScript.includes("translate('onboardCreateAndLaunch')"));
expectTrue('CreateProfileModal keeps save-only secondary action', createTemplate.includes('data-action="save-only"') && createTemplate.includes("$t('onboardSaveOnly')"));
expectTrue('CreateProfileModal keeps batch create label key', createScript.includes('onboardBatchCreate'));
expectTrue('CreateProfileModal keeps multi-line batch proxy creation', createTemplate.includes('customProxyLines.length > 1') && createScript.includes("split('\\n')"));
expectTrue('CreateProfileModal shows realtime batch count template', createTemplate.includes("translateWithParams('formUxBatchCountTemplate'") && /formUxBatchCountTemplate:\s*"将创建 \{count\} 个环境"/.test(zhCnSource));
expectTrue('CreateProfileModal keeps proxy connectivity test action', createTemplate.includes('data-action="test-proxy-connectivity"') && createScript.includes('handleTestProxyConnectivity'));
expectTrue('CreateProfileModal keeps unified cloudGuard quota guidance', createScript.includes("from '../utils/cloudGuard'") && createScript.includes('promptCloudGuard') && createScript.includes('resolveCloudGuardError') && createScript.includes('resolveQuotaPrompt'));

expectTrue('EditProfileModal keeps cookie import action', editTemplate.includes('openCookieImport') && editTemplate.includes('cookieManageImport'));
expectTrue('EditProfileModal keeps cookie JSON and Netscape export actions', editTemplate.includes('handleExportCookies(\'json\')') && editTemplate.includes('handleExportCookies(\'netscape\')'));
expectTrue('EditProfileModal keeps cookie clear confirmation flow', editTemplate.includes('handleClearCookies') && editTemplate.includes('clearConfirmVisible') && editScript.includes('async function handleClearCookies'));
expectTrue('EditProfileModal keeps remote debug port field', editTemplate.includes('remoteDebugPortLabel') && editTemplate.includes('v-model.number="form.debugPort"') && editScript.includes('form.debugPort = profile.debugPort || null'));
expectTrue('EditProfileModal keeps proxy connectivity test action', editTemplate.includes('data-action="test-proxy-connectivity"') && editScript.includes('handleTestProxyConnectivity'));

const extractKeys = (sourceText) => {
    const keys = new Set();
    sourceText.split(/\r?\n/).forEach((line) => {
        const match = line.match(/^\s{4}([A-Za-z0-9_]+):/);
        if (match) keys.add(match[1]);
    });
    return keys;
};

const englishKeys = extractKeys(i18nSource);
const chineseKeys = extractKeys(zhCnSource);
const missingInChinese = [...englishKeys].filter((key) => !chineseKeys.has(key));
const missingInEnglish = [...chineseKeys].filter((key) => !englishKeys.has(key));
expectEqual('i18n has no keys missing in Chinese locale', missingInChinese.join(','), '');
expectEqual('i18n has no keys missing in English locale', missingInEnglish.join(','), '');
expectEqual('i18n key counts stay symmetric', englishKeys.size, chineseKeys.size);

const expectedFormUxKeys = [
    'formUxEditTitle',
    'formUxSectionEnvironment',
    'formUxSectionLoginCookie',
    'formUxSectionFingerprint',
    'formUxSubgroupIdentity',
    'formUxSubgroupDisplay',
    'formUxSupplementary',
    'formUxProxyConfig',
    'formUxProxyTestLabel',
    'formUxBatchCountTemplate',
    'formUxEditSingleProxyHint',
    'formUxSelectPlaceholder',
    'formUxSearchPlaceholder',
    'formUxNoResults',
    'formUxDefaultAutoIp',
    'formUxDefaultNoChange',
    'formUxGroupDefault',
    'formUxSummaryAuto'
];
const englishFormUxKeys = [...englishKeys].filter((key) => key.startsWith('formUx'));
const chineseFormUxKeys = [...chineseKeys].filter((key) => key.startsWith('formUx'));
expectEqual('English formUx key count matches expected', englishFormUxKeys.length, expectedFormUxKeys.length);
expectEqual('Chinese formUx key count matches expected', chineseFormUxKeys.length, expectedFormUxKeys.length);
expectEqual('English formUx keys complete', expectedFormUxKeys.filter((key) => !englishKeys.has(key)).join(','), '');
expectEqual('Chinese formUx keys complete', expectedFormUxKeys.filter((key) => !chineseKeys.has(key)).join(','), '');
expectEqual('formUx English and Chinese key sets match', [...englishFormUxKeys].sort().join(','), [...chineseFormUxKeys].sort().join(','));

const combinedComponentSources = `${searchableSelectSource}\n${createModalSource}\n${editModalSource}`;
const referencedFormUxKeys = [...new Set(combinedComponentSources.match(/formUx[A-Za-z0-9_]+/g) || [])];
const missingReferencedKeys = referencedFormUxKeys.filter((key) => !englishKeys.has(key) || !chineseKeys.has(key));
expectEqual('all component formUx keys exist in both locales', missingReferencedKeys.join(','), '');

const changedFiles = [searchableSelectPath, createModalPath, editModalPath, i18nPath, zhCnPath];
const bomViolations = [];
const commentViolations = [];
changedFiles.forEach((relativePath) => {
    const absolutePath = path.join(projectRoot, relativePath);
    const buffer = fs.readFileSync(absolutePath);
    if (buffer.length >= 3 && buffer[0] === 0xEF && buffer[1] === 0xBB && buffer[2] === 0xBF) {
        bomViolations.push(relativePath);
    }
    const fullText = buffer.toString('utf8');
    const text = relativePath === zhCnPath ? fullText.slice(fullText.indexOf('onboardTitle:')) : fullText;
    if (text.includes('/*') || text.includes('*/') || text.includes('<!--')) {
        text.split(/\r?\n/).forEach((line, index) => {
            if (line.includes('/*') || line.includes('*/') || line.includes('<!--')) {
                commentViolations.push(`${relativePath}:${index + 1}:block`);
            }
        });
    }
    text.split(/\r?\n/).forEach((line, index) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || /\s\/\/\s/.test(line) || /;\s*\/\//.test(line)) {
            commentViolations.push(`${relativePath}:${index + 1}:line`);
        }
    });
});
expectEqual('changed files have no BOM', bomViolations.join(','), '');
expectEqual('changed files have no new comments', commentViolations.join(','), '');

console.log(`SUMMARY | checks=${checkCount} passed=${checkCount - failureCount} failed=${failureCount}`);
if (failureCount > 0) process.exitCode = 1;
