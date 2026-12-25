import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const BASELINE_COMMIT = '7cd4ef4';

const STORE_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'src', 'store', 'useProfileStore.js');
const LIST_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'src', 'components', 'ProfileList.vue');
const CARD_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'src', 'components', 'ProfileCard.vue');
const TOOLBAR_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'src', 'components', 'Toolbar.vue');
const BATCH_BAR_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'src', 'components', 'BatchActionBar.vue');
const MAIN_PATH = path.join(REPO_ROOT, 'src', 'main', 'index.js');
const I18N_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'i18n.js');
const ZH_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'locales', 'zh-CN.js');
const SELF_PATH = fileURLToPath(import.meta.url);

let passed = 0;

function check(name, condition, detail = '') {
    assert.ok(condition, detail ? `${name}: ${detail}` : name);
    passed += 1;
}

function equalValue(name, actual, expected) {
    assert.equal(actual, expected, `${name}: expected ${JSON.stringify(expected)} but got ${JSON.stringify(actual)}`);
    passed += 1;
}

function readText(filePath) {
    return fs.readFileSync(filePath, 'utf8');
}

function extractFunctionSource(fileContent, signature) {
    const startIndex = fileContent.indexOf(signature);
    assert.notEqual(startIndex, -1, `Function signature not found: ${signature}`);
    const closeParenIndex = fileContent.indexOf(') {', startIndex);
    assert.notEqual(closeParenIndex, -1, `Opening brace not found for: ${signature}`);
    const openBraceIndex = closeParenIndex + 2;
    let depth = 0;
    let inSingleQuote = false;
    let inDoubleQuote = false;
    let inTemplate = false;
    let escaped = false;
    for (let index = openBraceIndex; index < fileContent.length; index++) {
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

function extractTranslationKeys(source, startMarker, endMarker) {
    const startIndex = source.indexOf(startMarker);
    assert.notEqual(startIndex, -1, `Translation block start not found: ${startMarker}`);
    const endIndex = source.indexOf(endMarker, startIndex);
    assert.notEqual(endIndex, -1, `Translation block end not found: ${endMarker}`);
    const block = source.slice(startIndex, endIndex);
    const keys = [];
    const values = new Map();
    const keyPattern = /^\s{4}([A-Za-z0-9_]+):\s*("(?:[^"\\]|\\.)*")\s*,?\s*$/gm;
    let match;
    while ((match = keyPattern.exec(block)) !== null) {
        keys.push(match[1]);
        values.set(match[1], match[2]);
    }
    return { keys, values };
}

function readBaselineFile(relativePath) {
    const result = spawnSync('git', ['show', `${BASELINE_COMMIT}:${relativePath}`], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024
    });
    assert.equal(result.status, 0, `Unable to read baseline file: ${relativePath}`);
    return result.stdout;
}

function loadPureStoreFunctions() {
    const source = readText(STORE_PATH);
    const markerIndex = source.indexOf('export const useProfileStore');
    assert.notEqual(markerIndex, -1, 'useProfileStore export not found');
    const pureSource = source
        .slice(0, markerIndex)
        .split(/\r?\n/)
        .filter(line => !/^import\s/.test(line))
        .join('\n')
        .replace(/^export\s+/gm, '');
    const sandbox = {};
    vm.runInNewContext(pureSource, sandbox);
    return sandbox;
}

function loadCascadePositionFunction() {
    const source = readText(MAIN_PATH);
    const functionSource = extractFunctionSource(source, 'function computeCascadeWindowPosition(');
    return vm.runInNewContext(`(${functionSource})`);
}

const store = loadPureStoreFunctions();

const sampleProfiles = [
    { id: 'aaaa1111', name: 'Alpha Shop', notes: 'US buyer', tags: ['vip', 'us'], proxyStr: 'socks5://1.1.1.1:1080', createdAt: 100 },
    { id: 'bbbb2222', name: 'Beta Shop', notes: 'EU buyer', tags: ['eu'], proxyStr: '', createdAt: 300 },
    { id: 'cccc3333', name: 'Gamma Shop', notes: 'note only', tags: ['priority'], proxyStr: 'http://2.2.2.2:8080', createdAt: 200 }
];

equalValue('search matches name', store.filterProfilesForList({ profiles: sampleProfiles, searchText: 'gamma' }).length, 1);
equalValue('search matches id', store.filterProfilesForList({ profiles: sampleProfiles, searchText: 'BBBB' }).map(p => p.id)[0], 'bbbb2222');
equalValue('search matches notes', store.filterProfilesForList({ profiles: sampleProfiles, searchText: 'buyer' }).length, 2);
equalValue('search matches tag', store.filterProfilesForList({ profiles: sampleProfiles, searchText: 'priority' }).map(p => p.id)[0], 'cccc3333');
equalValue('search trims and ignores case', store.filterProfilesForList({ profiles: sampleProfiles, searchText: '  VIP  ' }).length, 1);
equalValue('status running filter', store.filterProfilesForList({ profiles: sampleProfiles, statusFilter: 'running', runningIds: ['aaaa1111'] }).map(p => p.id)[0], 'aaaa1111');
equalValue('status idle filter', store.filterProfilesForList({ profiles: sampleProfiles, statusFilter: 'idle', runningIds: ['aaaa1111'] }).length, 2);
equalValue('status unbound proxy filter', store.filterProfilesForList({ profiles: sampleProfiles, statusFilter: 'unbound-proxy' }).map(p => p.id)[0], 'bbbb2222');
equalValue('status filter combines with tag filter', store.filterProfilesForList({ profiles: sampleProfiles, statusFilter: 'unbound-proxy', selectedTag: 'eu' }).length, 1);
equalValue('status filter combines with search', store.filterProfilesForList({ profiles: sampleProfiles, statusFilter: 'running', runningIds: ['aaaa1111'], searchText: 'alpha' }).length, 1);
equalValue('status filter rejects mismatched combination', store.filterProfilesForList({ profiles: sampleProfiles, statusFilter: 'running', runningIds: ['aaaa1111'], selectedTag: 'eu' }).length, 0);
equalValue('untagged tag filter', store.filterProfilesForList({ profiles: sampleProfiles, selectedTag: '__untagged__' }).length, 0);
equalValue('untagged filter keeps profile without tags', store.filterProfilesForList({ profiles: [{ id: 'd1', name: 'Delta', tags: [] }, ...sampleProfiles], selectedTag: '__untagged__' }).map(p => p.id)[0], 'd1');
equalValue('combined tag search status filter', store.filterProfilesForList({ profiles: sampleProfiles, selectedTag: 'vip', searchText: 'buyer', statusFilter: 'running', runningIds: ['aaaa1111'] }).length, 1);
equalValue('empty search keeps all profiles', store.filterProfilesForList({ profiles: sampleProfiles }).length, 3);

equalValue('sort name ascending', store.sortProfilesForList(sampleProfiles, 'name').map(p => p.id).join(','), 'aaaa1111,bbbb2222,cccc3333');
equalValue('sort recent by createdAt descending', store.sortProfilesForList(sampleProfiles, 'recent').map(p => p.id).join(','), 'bbbb2222,cccc3333,aaaa1111');
equalValue('sort running first', store.sortProfilesForList(sampleProfiles, 'running-first', ['cccc3333']).map(p => p.id).join(','), 'cccc3333,aaaa1111,bbbb2222');
equalValue('sort default preserves order', store.sortProfilesForList(sampleProfiles, 'default').map(p => p.id).join(','), 'aaaa1111,bbbb2222,cccc3333');
const originalOrderBeforeSort = sampleProfiles.map(p => p.id).join(',');
store.sortProfilesForList(sampleProfiles, 'name');
equalValue('sort does not mutate source array', sampleProfiles.map(p => p.id).join(','), originalOrderBeforeSort);
equalValue('sort tolerates unknown mode', store.sortProfilesForList(sampleProfiles, 'unknown').length, 3);
equalValue('sort handles missing createdAt', store.sortProfilesForList([{ id: 'x', name: 'X' }, { id: 'y', name: 'Y', createdAt: 10 }], 'recent').map(p => p.id)[0], 'y');

equalValue('proxy node matches exact url', store.matchProxyNodeForProfile(sampleProfiles[0], [{ id: 'n1', url: 'socks5://1.1.1.1:1080', remark: 'Node A' }])?.id, 'n1');
equalValue('proxy node match trims whitespace', store.matchProxyNodeForProfile({ proxyStr: '  socks5://1.1.1.1:1080 ' }, [{ id: 'n1', url: 'socks5://1.1.1.1:1080' }])?.id, 'n1');
equalValue('proxy node unmatched for direct profile', store.matchProxyNodeForProfile(sampleProfiles[1], [{ id: 'n1', url: 'socks5://1.1.1.1:1080' }]), null);
equalValue('proxy node unmatched for different url', store.matchProxyNodeForProfile(sampleProfiles[2], [{ id: 'n1', url: 'socks5://1.1.1.1:1080' }]), null);
equalValue('proxy latency state ok', store.resolveProxyLatencyState({ latency: 86 }), 'ok');
equalValue('proxy latency state failed', store.resolveProxyLatencyState({ latency: -1 }), 'failed');
equalValue('proxy latency state untested', store.resolveProxyLatencyState({ latency: 0 }), 'untested');
equalValue('proxy latency state unmatched', store.resolveProxyLatencyState(null), 'unmatched');

equalValue('normalize tag input splits and dedupes', store.normalizeTagInput('clientA, US，clientA; warmup\nus').join('|'), 'clientA|US|warmup|us');
equalValue('merge tags add mode keeps existing', store.mergeBatchTags(['old'], ['new', 'old'], 'add').join('|'), 'old|new');
equalValue('merge tags replace mode drops existing', store.mergeBatchTags(['old'], ['new', 'old'], 'replace').join('|'), 'new|old');
equalValue('merge tags tolerates empty existing', store.mergeBatchTags(null, 'a,b', 'add').join('|'), 'a|b');

const proxyPartition = store.partitionBatchProxyTargets(sampleProfiles, ['aaaa1111', 'bbbb2222', 'missing-id', 'aaaa1111'], ['aaaa1111']);
equalValue('batch proxy updatable excludes running', proxyPartition.updatableIds.join(','), 'bbbb2222');
equalValue('batch proxy skipped lists running', proxyPartition.skippedRunningIds.join(','), 'aaaa1111');
equalValue('batch proxy ignores unknown ids', proxyPartition.updatableIds.includes('missing-id'), false);
const allRunningPartition = store.partitionBatchProxyTargets(sampleProfiles, ['aaaa1111', 'cccc3333'], ['aaaa1111', 'cccc3333']);
equalValue('batch proxy all running leaves no updatable', allRunningPartition.updatableIds.length, 0);
equalValue('batch proxy all running reports skipped', allRunningPartition.skippedRunningIds.length, 2);

const exportOutcome = await store.runBatchCookieExport(
    [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'Two' }, { id: 'p3', name: 'Three' }, { id: 'p4', name: 'Four' }],
    async (profileId) => {
        if (profileId === 'p2') throw new Error('cookie store locked');
        if (profileId === 'p3') return { content: 'not-json' };
        return { content: JSON.stringify([{ name: 'sid', value: profileId }]) };
    }
);
equalValue('batch export total counts all targets', exportOutcome.total, 4);
equalValue('batch export succeeds despite failures', exportOutcome.succeededIds.join(','), 'p1,p4');
equalValue('batch export collects failed items', exportOutcome.failedItems.map(item => item.id).join(','), 'p2,p3');
equalValue('batch export keeps failure reason', exportOutcome.failedItems[0].message, 'cookie store locked');
equalValue('batch export bundle contains only successful ids', Object.keys(exportOutcome.bundle).sort().join(','), 'p1,p4');
equalValue('batch export bundle keeps cookies array', exportOutcome.bundle.p1[0].value, 'p1');
const emptyExportOutcome = await store.runBatchCookieExport([], async () => ({ content: '[]' }));
equalValue('batch export empty target list is safe', emptyExportOutcome.total, 0);
const allFailedOutcome = await store.runBatchCookieExport([{ id: 'q1', name: 'Q1' }], async () => { throw new Error('boom'); });
equalValue('batch export all failed still summarizes', allFailedOutcome.failedItems.length === 1 && allFailedOutcome.succeededIds.length === 0, true);

const computeCascadeWindowPosition = loadCascadePositionFunction();
const primaryWorkArea = { x: 0, y: 0, width: 1920, height: 1040 };
const cascadeWindowSize = { width: 1280, height: 800 };
const cascadePositions = [];
for (let activeCount = 0; activeCount < 10; activeCount++) {
    const position = computeCascadeWindowPosition({ workArea: primaryWorkArea, windowSize: cascadeWindowSize, activeCount });
    cascadePositions.push(position);
    check(`cascade in bounds x for activeCount ${activeCount}`, position.x >= 0 && position.x + position.width <= primaryWorkArea.width, JSON.stringify(position));
    check(`cascade in bounds y for activeCount ${activeCount}`, position.y >= 0 && position.y + position.height <= primaryWorkArea.height, JSON.stringify(position));
    equalValue(`cascade slot ordinal for activeCount ${activeCount}`, position.slot, activeCount + 1);
}
const uniqueCascadeKeys = new Set(cascadePositions.map(item => `${item.x},${item.y}`));
equalValue('cascade avoids identical stacked coordinates', uniqueCascadeKeys.size, cascadePositions.length);
check('cascade first window sits at work area origin', cascadePositions[0].x === 0 && cascadePositions[0].y === 0);
check('cascade second window offsets from first', cascadePositions[1].x > cascadePositions[0].x || cascadePositions[1].y > cascadePositions[0].y);
equalValue('cascade steps by 36px', cascadePositions[1].x - cascadePositions[0].x, 36);

const negativeOrigin = computeCascadeWindowPosition({
    workArea: { x: -1920, y: -120, width: 1920, height: 1040 },
    windowSize: cascadeWindowSize,
    activeCount: 5
});
check('cascade negative origin stays on screen x', negativeOrigin.x >= -1920 && negativeOrigin.x + negativeOrigin.width <= 0, JSON.stringify(negativeOrigin));
check('cascade negative origin stays on screen y', negativeOrigin.y >= -120 && negativeOrigin.y + negativeOrigin.height <= 920, JSON.stringify(negativeOrigin));

const smallWorkArea = computeCascadeWindowPosition({
    workArea: { x: 10, y: 20, width: 800, height: 600 },
    windowSize: { width: 1280, height: 800 },
    activeCount: 3
});
check('cascade clamps oversized window to work area', smallWorkArea.width === 800 && smallWorkArea.height === 600, JSON.stringify(smallWorkArea));
check('cascade small area stays inside x bounds', smallWorkArea.x >= 10 && smallWorkArea.x + smallWorkArea.width <= 810, JSON.stringify(smallWorkArea));
check('cascade small area stays inside y bounds', smallWorkArea.y >= 20 && smallWorkArea.y + smallWorkArea.height <= 620, JSON.stringify(smallWorkArea));

const overflowPosition = computeCascadeWindowPosition({ workArea: primaryWorkArea, windowSize: cascadeWindowSize, activeCount: 9999 });
check('cascade wraps overflow inside work area', overflowPosition.x >= 0 && overflowPosition.x + overflowPosition.width <= primaryWorkArea.width && overflowPosition.y >= 0 && overflowPosition.y + overflowPosition.height <= primaryWorkArea.height, JSON.stringify(overflowPosition));
const fallbackPosition = computeCascadeWindowPosition({ workArea: null, windowSize: null, activeCount: 2 });
check('cascade handles missing work area and window size', Number.isFinite(fallbackPosition.x) && Number.isFinite(fallbackPosition.y) && fallbackPosition.width > 0 && fallbackPosition.height > 0, JSON.stringify(fallbackPosition));

const listSource = readText(LIST_PATH);
const colWidthMatches = [...listSource.matchAll(/col\.(col-[a-z]+)\s*\{\s*width:\s*(\d+)px;\s*\}/g)];
equalValue('list declares seven fixed columns', colWidthMatches.length, 7);
const columnWidths = Object.fromEntries(colWidthMatches.map(match => [match[1], Number(match[2])]));
const totalFixedWidth = Object.values(columnWidths).reduce((sum, width) => sum + width, 0);
check('list fixed column widths sum <= 760px', totalFixedWidth <= 760, `sum=${totalFixedWidth}`);
equalValue('list actions column fixed width 150px', columnWidths['col-actions'], 150);
equalValue('list profile column width', columnWidths['col-profile'], 166);
check('list removes index column', !listSource.includes('cell-index') && !listSource.includes('columnIndex'));
check('list header order matches requirement', listSource.indexOf("$t('columnProfile')") < listSource.indexOf("$t('columnStatus')") &&
    listSource.indexOf("$t('columnStatus')") < listSource.indexOf("$t('columnProxy')") &&
    listSource.indexOf("$t('columnProxy')") < listSource.indexOf("$t('columnTags')") &&
    listSource.indexOf("$t('columnTags')") < listSource.indexOf("$t('columnCookie')") &&
    listSource.indexOf("$t('columnCookie')") < listSource.indexOf("$t('columnActions')"));
check('list merges notes into second profile line', listSource.includes('profile-notes-summary') && listSource.includes('profile-sub-line'));
check('list extracts kernel chip', listSource.includes('kernel-chip') && listSource.includes("$t('listUxKernelChipTitle')"));
check('list proxy uses proxy store node match and latency chip', listSource.includes('useProxyStore') && listSource.includes('matchProxyNodeForProfile') && listSource.includes('latency-chip'));
check('list shows recent launch failure state and retry', listSource.includes('data-action="recent-launch-failure"') && listSource.includes('data-action="retry-launch-failure"') && listSource.includes("$t('listUxRecentLaunchFailed')"));
check('list shows running window slot hint', listSource.includes('window-slot-badge') && listSource.includes('windowSlotOf'));
check('list keeps empty state create button', listSource.includes('data-action="empty-create-profile"'));
check('list keeps virtual scrolling', listSource.includes('virtualTable') && listSource.includes('visibleRows') && listSource.includes('rowHeight'));
check('list hides secondary columns responsively', listSource.includes('@media (max-width: 1180px)') && listSource.includes('@media (max-width: 1080px)') && listSource.includes('col-tags'));
check('list actions are primary plus edit plus more', listSource.includes("data-action=\"bring-to-front\"") && listSource.includes("$t('editAction')") && listSource.includes("$t('moreActions')"));

const cardSource = readText(CARD_PATH);
check('card shows kernel chip', cardSource.includes('card-kernel-chip'));
check('card shows proxy latency chip from proxy store', cardSource.includes('useProxyStore') && cardSource.includes('matchProxyNodeForProfile') && cardSource.includes('latency-chip'));
check('card shows recent launch failure and retry', cardSource.includes('data-action="recent-launch-failure"') && cardSource.includes('data-action="retry-launch-failure"'));
check('card shows running window slot hint', cardSource.includes('window-slot-badge') && cardSource.includes('windowSlotOf'));
check('card opens profile through store action', cardSource.includes('profileStore.launchProfile'));

const toolbarSource = readText(TOOLBAR_PATH);
for (const filterValue of ['all', 'running', 'idle', 'unbound-proxy']) {
    check(`toolbar exposes status filter ${filterValue}`, toolbarSource.includes(`:data-status-filter="option.value"`) && toolbarSource.includes(`value: '${filterValue}'`));
}
check('toolbar exposes sort control', toolbarSource.includes('data-action="sort-profiles"') && toolbarSource.includes("value: 'running-first'") && toolbarSource.includes("value: 'recent'"));
check('toolbar keeps Ctrl+K focus shortcut', toolbarSource.includes("toLowerCase() !== 'k'") && toolbarSource.includes('searchInputRef.value?.focus()'));
check('toolbar Enter launches first match with hint', toolbarSource.includes('@keydown.enter.prevent="handleSearchEnter"') && toolbarSource.includes('data-hint="search-enter-launch"') && toolbarSource.includes('searchEnterTarget'));
check('toolbar guards empty search Enter', toolbarSource.includes("if (!String(profileStore.searchText || '').trim()) return;") && toolbarSource.includes('if (!target) return;'));
check('toolbar exposes stop all running action', toolbarSource.includes('data-action="stop-all-running"') && toolbarSource.includes('stopAllRunningProfiles'));

const batchBarSource = readText(BATCH_BAR_PATH);
for (const action of ['batch-launch', 'batch-stop', 'batch-change-proxy', 'batch-change-tags', 'batch-export-cookies', 'batch-stop-all', 'batch-delete']) {
    check(`batch bar exposes ${action}`, batchBarSource.includes(`data-action="${action}"`));
}
check('batch bar warns and skips running profiles for proxy changes', batchBarSource.includes('batchOpsProxyRunningSkip') && batchBarSource.includes('batchUpdateProxy'));
check('batch bar applies tag add and replace modes', batchBarSource.includes('batchUpdateTags') && batchBarSource.includes("value=\"add\"") && batchBarSource.includes("value=\"replace\""));
check('batch bar export summarizes success and failure', batchBarSource.includes('exportSelectedCookies') && batchBarSource.includes('batchOpsExportDone') && batchBarSource.includes('batchOpsExportFailedItem'));

const storeSource = readText(STORE_PATH);
check('store defines status filter and sort mode state', storeSource.includes('const statusFilter = ref(') && storeSource.includes('const sortMode = ref('));
check('store records and clears recent launch failures', storeSource.includes('recordLaunchFailure') && storeSource.includes('clearLaunchFailure') && storeSource.includes('clearLaunchFailure(profileId)'));
check('store batch proxy partitions running profiles', storeSource.includes('partitionBatchProxyTargets(profiles.value, ids, runningIds.value)'));
check('store batch tags merges with mode', storeSource.includes('mergeBatchTags(profile.tags, tagsInput, mode)'));
check('store batch export runs tolerant loop', storeSource.includes('runBatchCookieExport(targets,') && storeSource.includes('profileService.exportCookies'));
check('store keeps runtime window slots', storeSource.includes('windowSlots.value = runtimeState?.windowSlots') && storeSource.includes('windowSlotOf'));

const mainSource = readText(MAIN_PATH);
check('main computes cascade window position', mainSource.includes('function computeCascadeWindowPosition(') && mainSource.includes('function allocateProfileWindowSlot('));
check('main passes window position launch arg', mainSource.includes('launchArgs.push(`--window-position=${cascadeWindow.x},${cascadeWindow.y}`);'));
check('main exposes window slots in runtime state', mainSource.includes('windowSlots: readProfileWindowSlots()'));
check('main releases window slot on stop and launch failure', mainSource.split('releaseProfileWindowSlot(profileId);').length - 1 >= 3);
check('main does not add DOM watermark injection', !mainSource.includes('webContents.insertCSS') && !mainSource.includes('executeJavaScript(`#geekez-watermark'));
check('main keeps watermark default off resolvers', mainSource.split("watermarkStyle === 'banner' || watermarkStyle === 'enhanced' ? watermarkStyle : 'off'").length - 1 === 2);

const enTranslations = extractTranslationKeys(readText(I18N_PATH), 'const enTranslations = {', '\n};');
const zhTranslations = extractTranslationKeys(readText(ZH_PATH), 'window.zhCN = {', '\n};');
const enKeySet = new Set(enTranslations.keys);
const zhKeySet = new Set(zhTranslations.keys);
equalValue('i18n key counts symmetric', enKeySet.size, zhKeySet.size);
const missingInZh = [...enKeySet].filter(key => !zhKeySet.has(key));
const missingInEn = [...zhKeySet].filter(key => !enKeySet.has(key));
check('i18n has no keys missing in zh-CN', missingInZh.length === 0, missingInZh.join(','));
check('i18n has no keys missing in en', missingInEn.length === 0, missingInEn.join(','));
const newPrefixKeys = [...enKeySet].filter(key => key.startsWith('listUx') || key.startsWith('batchOps'));
check('i18n appends listUx and batchOps keys', newPrefixKeys.some(key => key.startsWith('listUx')) && newPrefixKeys.some(key => key.startsWith('batchOps')));
check('i18n new keys exist in both languages', newPrefixKeys.every(key => zhKeySet.has(key)));
const newKeysEn = enTranslations.keys.filter(key => key.startsWith('listUx') || key.startsWith('batchOps'));
const newKeysZh = zhTranslations.keys.filter(key => key.startsWith('listUx') || key.startsWith('batchOps'));
check('i18n new keys have no duplicate definitions', new Set(newKeysEn).size === newKeysEn.length && new Set(newKeysZh).size === newKeysZh.length);

const baselineEn = extractTranslationKeys(readBaselineFile('src/renderer/i18n.js'), 'const enTranslations = {', '\n};');
const baselineZh = extractTranslationKeys(readBaselineFile('src/renderer/locales/zh-CN.js'), 'window.zhCN = {', '\n};');
equalValue('i18n en keys only appended', enTranslations.keys.slice(0, baselineEn.keys.length).join(','), baselineEn.keys.join(','));
equalValue('i18n zh keys only appended', zhTranslations.keys.slice(0, baselineZh.keys.length).join(','), baselineZh.keys.join(','));
const changedBaselineValues = baselineEn.keys.filter(key => enTranslations.values.get(key) !== baselineEn.values.get(key))
    .concat(baselineZh.keys.filter(key => zhTranslations.values.get(key) !== baselineZh.values.get(key)));
equalValue('i18n existing key values unchanged', changedBaselineValues.length, 0);

const changedFiles = [
    'src/renderer/src/components/ProfileList.vue',
    'src/renderer/src/components/ProfileCard.vue',
    'src/renderer/src/components/Toolbar.vue',
    'src/renderer/src/components/BatchActionBar.vue',
    'src/renderer/src/store/useProfileStore.js',
    'src/main/index.js',
    'src/renderer/i18n.js',
    'src/renderer/locales/zh-CN.js'
];

for (const relativePath of [...changedFiles, 'scripts/verify-p1e-list-ops.mjs']) {
    const buffer = fs.readFileSync(path.join(REPO_ROOT, relativePath));
    check(`no BOM ${relativePath}`, !(buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf));
}

const diffResult = spawnSync('git', ['diff', '-U0', BASELINE_COMMIT, '--', ...changedFiles], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
});
check('git diff against baseline succeeded', diffResult.status === 0, diffResult.stderr || '');
const addedLines = diffResult.stdout.split(/\r?\n/).filter(line => line.startsWith('+') && !line.startsWith('+++'));
const commentAddedLines = addedLines.filter(line => /^\+\s*(\/\/|\/\*|\*|<!--)/.test(line));
equalValue('no newly added comment lines in changed files', commentAddedLines.length, 0);

const storeCommentLines = storeSource.split(/\r?\n/).filter(line => /^\s*(\/\/|\/\*|\*)/.test(line));
equalValue('useProfileStore has zero comment lines', storeCommentLines.length, 0);
const selfSource = readText(SELF_PATH);
const selfCommentLines = selfSource.split(/\r?\n/).filter(line => /^\s*(\/\/|\/\*|\*|<!--)/.test(line));
equalValue('verify script has zero comment lines', selfCommentLines.length, 0);

console.log(JSON.stringify({ ok: true, passed, columnWidthTotal: totalFixedWidth, i18nKeys: enKeySet.size }, null, 2));
