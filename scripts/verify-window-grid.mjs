import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const windowManager = require('../src/main/window-manager.js');
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const GUARD_DIR = path.join(REPO_ROOT, 'src', 'main', 'guard');
const BASELINE_COMMIT = 'd1a548c';
let passed = 0;

function check(name, condition, detail = '') {
    assert.ok(condition, detail ? `${name}: ${detail}` : name);
    passed += 1;
}

function equalValue(name, actual, expected) {
    assert.equal(actual, expected, `${name}: expected ${JSON.stringify(expected)} but got ${JSON.stringify(actual)}`);
    passed += 1;
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function distinctCount(rects, key) {
    return new Set(rects.map(rect => rect[key])).size;
}

function rectsOverlap(left, right) {
    const horizontalOverlap = Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x);
    const verticalOverlap = Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y);
    return horizontalOverlap > 0 && verticalOverlap > 0;
}

function screenRectsOverlap(left, right) {
    const horizontalOverlap = Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x);
    const verticalOverlap = Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y);
    return horizontalOverlap > 0 && verticalOverlap > 0;
}

function verifyGridAlgorithms() {
    const workArea = { x: 0, y: 0, width: 1920, height: 1080 };
    const expectedDimensions = {
        1: [1, 1],
        2: [2, 1],
        3: [2, 2],
        4: [2, 2],
        5: [3, 2],
        6: [3, 2],
        7: [3, 3],
        8: [3, 3],
        9: [3, 3],
        10: [4, 3],
        11: [4, 3],
        12: [4, 3]
    };
    for (let count = 1; count <= 12; count += 1) {
        const rects = windowManager.computeGridLayout(count, workArea, { cols: 'auto', gap: 8 });
        equalValue(`grid rect count for ${count} windows`, rects.length, count);
        const [expectedCols, expectedRows] = expectedDimensions[count];
        equalValue(`grid columns for ${count} windows`, distinctCount(rects, 'x'), expectedCols);
        equalValue(`grid rows for ${count} windows`, distinctCount(rects, 'y'), expectedRows);
        for (const rect of rects) {
            check(`grid rect integer for ${count} windows`, Number.isInteger(rect.x) && Number.isInteger(rect.y) && Number.isInteger(rect.width) && Number.isInteger(rect.height), JSON.stringify(rect));
            check(`grid rect inside work area for ${count} windows`, rect.x >= workArea.x && rect.y >= workArea.y && rect.x + rect.width <= workArea.x + workArea.width && rect.y + rect.height <= workArea.y + workArea.height, JSON.stringify(rect));
        }
        for (let leftIndex = 0; leftIndex < rects.length; leftIndex += 1) {
            for (let rightIndex = leftIndex + 1; rightIndex < rects.length; rightIndex += 1) {
                check(`grid no overlap ${count} windows ${leftIndex}-${rightIndex}`, !rectsOverlap(rects[leftIndex], rects[rightIndex]), `${JSON.stringify(rects[leftIndex])} ${JSON.stringify(rects[rightIndex])}`);
            }
        }
    }

    const twoRect = windowManager.computeGridLayout(2, workArea, { cols: 'auto', gap: 8 });
    equalValue('grid horizontal gap exact', twoRect[1].x - (twoRect[0].x + twoRect[0].width), 8);
    const fourRect = windowManager.computeGridLayout(4, workArea, { cols: 'auto', gap: 10 });
    equalValue('grid vertical gap exact', fourRect[2].y - (fourRect[0].y + fourRect[0].height), 10);

    const twoColumns = windowManager.computeGridLayout(5, workArea, { cols: 2, gap: 8 });
    equalValue('grid fixed 2 columns x positions', distinctCount(twoColumns, 'x'), 2);
    equalValue('grid fixed 2 columns y positions', distinctCount(twoColumns, 'y'), 3);
    const threeColumns = windowManager.computeGridLayout(5, workArea, { cols: 3, gap: 8 });
    equalValue('grid fixed 3 columns x positions', distinctCount(threeColumns, 'x'), 3);
    equalValue('grid fixed 3 columns y positions', distinctCount(threeColumns, 'y'), 2);
    const fourColumns = windowManager.computeGridLayout(5, workArea, { cols: 4, gap: 8 });
    equalValue('grid fixed 4 columns x positions', distinctCount(fourColumns, 'x'), 4);
    equalValue('grid fixed 4 columns y positions', distinctCount(fourColumns, 'y'), 2);
    const singleWithFourColumns = windowManager.computeGridLayout(1, workArea, { cols: 4, gap: 8 });
    check('grid single window ignores excess columns', singleWithFourColumns.length === 1 && singleWithFourColumns[0].width === workArea.width && singleWithFourColumns[0].height === workArea.height, JSON.stringify(singleWithFourColumns));
    equalValue('grid zero count returns empty', windowManager.computeGridLayout(0, workArea, { cols: 2 }).length, 0);

    const minWidthRects = windowManager.computeGridLayout(2, workArea, { cols: 2, gap: 0, minWidth: 1000, minHeight: 240 });
    equalValue('grid minimum width fallback honored', minWidthRects[0].width, 1000);
    const minHeightRects = windowManager.computeGridLayout(3, { x: 0, y: 0, width: 1920, height: 900 }, { cols: 2, gap: 0, minWidth: 320, minHeight: 500 });
    equalValue('grid minimum height fallback honored', minHeightRects[0].height, 500);
    const oversizedMinRects = windowManager.computeGridLayout(1, { x: 0, y: 0, width: 800, height: 600 }, { minWidth: 2000, minHeight: 2000, gap: 0 });
    check('grid minimum size capped by work area', oversizedMinRects[0].width === 800 && oversizedMinRects[0].height === 600, JSON.stringify(oversizedMinRects));

    const dpiSrc = { x: -100, y: 50, width: 1600, height: 900 };
    const widthsAtScale = [];
    for (const scaleFactor of [1, 1.25, 1.5, 2]) {
        const scaledArea = {
            x: Math.round(dpiSrc.x * scaleFactor),
            y: Math.round(dpiSrc.y * scaleFactor),
            width: Math.round(dpiSrc.width * scaleFactor),
            height: Math.round(dpiSrc.height * scaleFactor)
        };
        const single = windowManager.computeGridLayout(1, dpiSrc, { scaleFactor, gap: 0 });
        check(`grid dpi ${scaleFactor} single covers physical work area`, single[0].x === scaledArea.x && single[0].y === scaledArea.y && single[0].width === scaledArea.width && single[0].height === scaledArea.height, JSON.stringify(single));
        const scaledRects = windowManager.computeGridLayout(4, dpiSrc, { cols: 2, gap: 10, scaleFactor });
        widthsAtScale.push(scaledRects[0].width);
        for (const rect of scaledRects) {
            check(`grid dpi ${scaleFactor} integer coordinates`, [rect.x, rect.y, rect.width, rect.height].every(Number.isInteger), JSON.stringify(rect));
            check(`grid dpi ${scaleFactor} inside scaled work area`, rect.x >= scaledArea.x && rect.y >= scaledArea.y && rect.x + rect.width <= scaledArea.x + scaledArea.width && rect.y + rect.height <= scaledArea.y + scaledArea.height, JSON.stringify(rect));
        }
        for (let leftIndex = 0; leftIndex < scaledRects.length; leftIndex += 1) {
            for (let rightIndex = leftIndex + 1; rightIndex < scaledRects.length; rightIndex += 1) {
                check(`grid dpi ${scaleFactor} no overlap ${leftIndex}-${rightIndex}`, !rectsOverlap(scaledRects[leftIndex], scaledRects[rightIndex]), JSON.stringify(scaledRects));
            }
        }
        check(`grid dpi ${scaleFactor} gap scaled`, scaledRects[1].x - (scaledRects[0].x + scaledRects[0].width) >= Math.round(10 * scaleFactor) - 1, `${scaledRects[1].x - (scaledRects[0].x + scaledRects[0].width)}`);
    }
    check('grid widths grow with dpi scale', widthsAtScale[0] < widthsAtScale[1] && widthsAtScale[1] < widthsAtScale[2] && widthsAtScale[2] < widthsAtScale[3], JSON.stringify(widthsAtScale));
}

function verifyCascadeAndCenterAlgorithms() {
    const workArea = { x: 0, y: 0, width: 1920, height: 1080 };
    const cascadeRects = windowManager.computeCascadeLayout(6, workArea, { step: 36 });
    equalValue('cascade rect count', cascadeRects.length, 6);
    check('cascade first window at origin', cascadeRects[0].x === workArea.x && cascadeRects[0].y === workArea.y, JSON.stringify(cascadeRects[0]));
    equalValue('cascade step x', cascadeRects[1].x - cascadeRects[0].x, 36);
    equalValue('cascade step y', cascadeRects[1].y - cascadeRects[0].y, 36);
    for (const rect of cascadeRects) {
        check('cascade rect inside work area', rect.x >= workArea.x && rect.y >= workArea.y && rect.x + rect.width <= workArea.x + workArea.width && rect.y + rect.height <= workArea.y + workArea.height, JSON.stringify(rect));
    }
    const smallArea = { x: 10, y: 20, width: 800, height: 600 };
    const wrappedRects = windowManager.computeCascadeLayout(36, smallArea, { step: 36, width: 600, height: 480 });
    for (const rect of wrappedRects) {
        check('cascade wrapped rect inside small work area', rect.x >= smallArea.x && rect.y >= smallArea.y && rect.x + rect.width <= smallArea.x + smallArea.width && rect.y + rect.height <= smallArea.y + smallArea.height, JSON.stringify(rect));
    }
    const maxOffsetX = smallArea.width - wrappedRects[0].width;
    const maxOffsetY = smallArea.height - wrappedRects[0].height;
    const capacity = Math.min(Math.floor(maxOffsetX / 36), Math.floor(maxOffsetY / 36)) + 1;
    check('cascade wraps overflow back to origin', capacity >= 2 && wrappedRects[capacity].x === wrappedRects[0].x && wrappedRects[capacity].y === wrappedRects[0].y, JSON.stringify({ capacity, rect: wrappedRects[capacity] }));
    const minifiedCascade = windowManager.computeCascadeLayout(1, { x: 0, y: 0, width: 400, height: 300 }, { width: 100, height: 100, step: 36 });
    check('cascade honors minimum width fallback', minifiedCascade[0].width >= 320 && minifiedCascade[0].height >= 240, JSON.stringify(minifiedCascade[0]));
    const scaledCascade = windowManager.computeCascadeLayout(4, workArea, { step: 36, scaleFactor: 1.5 });
    for (const rect of scaledCascade) {
        check('cascade dpi integer coordinates', [rect.x, rect.y, rect.width, rect.height].every(Number.isInteger), JSON.stringify(rect));
        check('cascade dpi inside physical work area', rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= 2880 && rect.y + rect.height <= 1620, JSON.stringify(rect));
    }
    equalValue('cascade dpi step scaled', scaledCascade[1].x - scaledCascade[0].x, 54);
    equalValue('cascade zero count empty', windowManager.computeCascadeLayout(0, workArea).length, 0);

    const centered = windowManager.computeCenterLayout(workArea);
    equalValue('center width ratio', centered.width, 1536);
    equalValue('center height ratio', centered.height, 918);
    equalValue('center x', centered.x, 192);
    equalValue('center y', centered.y, 81);
    const scaledCenter = windowManager.computeCenterLayout(workArea, { scaleFactor: 1.5 });
    check('center dpi integer coordinates', [scaledCenter.x, scaledCenter.y, scaledCenter.width, scaledCenter.height].every(Number.isInteger), JSON.stringify(scaledCenter));
    equalValue('center dpi width', scaledCenter.width, 2304);
    equalValue('center dpi height', scaledCenter.height, 1377);
    equalValue('center dpi x', scaledCenter.x, 288);
    equalValue('center dpi y', scaledCenter.y, 122);
    const customCenter = windowManager.computeCenterLayout({ x: 100, y: 50, width: 1000, height: 800 }, { widthRatio: 0.5, heightRatio: 0.5, minWidth: 100, minHeight: 100 });
    check('center custom ratios centered', customCenter.width === 500 && customCenter.height === 400 && customCenter.x === 350 && customCenter.y === 250, JSON.stringify(customCenter));

    const rightMonitorDisplay = {
        workArea: { x: 1920, y: 0, width: 1280, height: 693 },
        scaleFactor: 1.5
    };
    const rightResolved = windowManager.resolveDisplayPhysicalWorkArea(rightMonitorDisplay, () => ({ x: 1920, y: 0, width: 1920, height: 1040 }));
    equalValue('mixed-dpi right monitor keeps physical origin x=1920', rightResolved.workArea.x, 1920);
    equalValue('mixed-dpi right monitor uses scaleFactor 1 after dipToScreenRect', rightResolved.scaleFactor, 1);
    equalValue('mixed-dpi right monitor retains spacingScaleFactor 1.5', rightResolved.spacingScaleFactor, 1.5);
    const rightGrid = windowManager.computeGridLayout(2, rightResolved.workArea, {
        cols: 2,
        gap: 8,
        scaleFactor: rightResolved.scaleFactor,
        spacingScaleFactor: rightResolved.spacingScaleFactor
    });
    equalValue('mixed-dpi right monitor grid starts at physical x=1920', rightGrid[0].x, 1920);
    check('mixed-dpi right monitor grid stays within physical right monitor bounds', rightGrid.every(rect => rect.x >= 1920 && rect.x + rect.width <= 3840 && rect.y >= 0 && rect.y + rect.height <= 1040), JSON.stringify(rightGrid));

    const leftMonitorDisplay = {
        workArea: { x: -1920, y: 0, width: 1536, height: 832 },
        scaleFactor: 1.25
    };
    const leftResolved = windowManager.resolveDisplayPhysicalWorkArea(leftMonitorDisplay, () => ({ x: -1920, y: 0, width: 1920, height: 1040 }));
    equalValue('mixed-dpi left monitor keeps negative physical origin x=-1920', leftResolved.workArea.x, -1920);
    const leftCenter = windowManager.computeCenterLayout(leftResolved.workArea, {
        scaleFactor: leftResolved.scaleFactor,
        spacingScaleFactor: leftResolved.spacingScaleFactor
    });
    check('mixed-dpi left monitor centered rect stays within negative monitor bounds', leftCenter.x >= -1920 && leftCenter.x + leftCenter.width <= 0, JSON.stringify(leftCenter));

    const moveFailureResult = windowManager.arrangeRunningWindows(
        [
            { profileId: 'win-ok', windowIndex: 1, pid: 1001 },
            { profileId: 'win-fail', windowIndex: 2, pid: 1002 }
        ],
        [
            { x: 0, y: 0, width: 800, height: 600 },
            { x: 800, y: 0, width: 800, height: 600 }
        ],
        {
            executeAction: () => ({
                arrangedCount: 1,
                missingCount: 0,
                failedCount: 1,
                windows: [
                    { profileId: 'win-ok', windowIndex: 1, hwnd: 101, found: true, arranged: true, moveSucceeded: true, iconicAfter: false, beforeRect: { x: 10, y: 10, width: 800, height: 600 }, afterRect: { x: 0, y: 0, width: 800, height: 600 } },
                    { profileId: 'win-fail', windowIndex: 2, hwnd: 102, found: true, arranged: false, moveSucceeded: false, iconicAfter: false, beforeRect: { x: 20, y: 20, width: 800, height: 600 }, afterRect: { x: 20, y: 20, width: 800, height: 600 } }
                ]
            })
        }
    );
    equalValue('SetWindowPos failure does not count as arranged', moveFailureResult.arrangedCount, 1);
    equalValue('SetWindowPos failure increments failedCount', moveFailureResult.failedCount, 1);
    equalValue('SetWindowPos failure missingCount remains zero', moveFailureResult.missingCount, 0);
    equalValue('SetWindowPos failed window marked arranged false', moveFailureResult.windows[1].arranged, false);
}

function verifyProfileDisplayNameSync() {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'geekez-window-name-'));
    try {
        const userDataDir = path.join(tempRoot, 'profile-a', 'browser_data');
        const defaultDir = path.join(userDataDir, 'Default');
        fs.mkdirSync(defaultDir, { recursive: true });
        const preferencesPath = path.join(defaultDir, 'Preferences');
        const localStatePath = path.join(userDataDir, 'Local State');
        const preferencesSource = {
            profile: { name: 'Old Name', exit_type: 'Normal', exited_cleanly: true, content_settings: { exceptions: { a: 1 } } },
            cookies: { keep: 'yes' },
            webrtc: { ip_handling_policy: 'disable_non_proxied_udp' },
            bookmark_bar: { show_on_all_tabs: true },
            geekezExtra: { nested: [1, 2, 3] }
        };
        const localStateSource = {
            profile: {
                info_cache: {
                    Default: { name: 'Old Name', short_name: 'Old', active_time: 123, gaia_name: '', user_name: '' },
                    Other: { name: 'Keep Other', active_time: 456 }
                },
                last_used: 'Default'
            },
            os_crypt: { encrypted_key: 'keep' },
            variations_permanent_country: 'us'
        };
        fs.writeFileSync(preferencesPath, JSON.stringify(preferencesSource), 'utf8');
        fs.writeFileSync(localStatePath, JSON.stringify(localStateSource), 'utf8');
        const cookiesPath = path.join(defaultDir, 'Cookies');
        const networkCookiesPath = path.join(defaultDir, 'Network', 'Cookies');
        fs.mkdirSync(path.dirname(networkCookiesPath), { recursive: true });
        fs.writeFileSync(cookiesPath, 'cookie-sentinel-a', 'utf8');
        fs.writeFileSync(networkCookiesPath, 'cookie-sentinel-b', 'utf8');

        const firstSync = windowManager.syncChromiumProfileDisplayName(userDataDir, '#2 环境乙');
        check('sync reports both files updated', firstSync.preferencesUpdated === true && firstSync.localStateUpdated === true, JSON.stringify(firstSync));
        const preferencesBuffer = fs.readFileSync(preferencesPath);
        const localStateBuffer = fs.readFileSync(localStatePath);
        check('synced Preferences has no BOM', !(preferencesBuffer[0] === 0xef && preferencesBuffer[1] === 0xbb && preferencesBuffer[2] === 0xbf));
        check('synced Local State has no BOM', !(localStateBuffer[0] === 0xef && localStateBuffer[1] === 0xbb && localStateBuffer[2] === 0xbf));
        const preferencesAfter = JSON.parse(fs.readFileSync(preferencesPath, 'utf8'));
        const localStateAfter = JSON.parse(fs.readFileSync(localStatePath, 'utf8'));
        equalValue('preferences profile name updated', preferencesAfter.profile.name, '#2 环境乙');
        equalValue('preferences exit type preserved', preferencesAfter.profile.exit_type, 'Normal');
        equalValue('preferences content settings preserved', preferencesAfter.profile.content_settings.exceptions.a, 1);
        equalValue('preferences cookies field preserved', preferencesAfter.cookies.keep, 'yes');
        equalValue('preferences webrtc policy preserved', preferencesAfter.webrtc.ip_handling_policy, 'disable_non_proxied_udp');
        equalValue('preferences bookmark field preserved', preferencesAfter.bookmark_bar.show_on_all_tabs, true);
        equalValue('preferences extraneous field preserved', JSON.stringify(preferencesAfter.geekezExtra), JSON.stringify(preferencesSource.geekezExtra));
        equalValue('local state default name updated', localStateAfter.profile.info_cache.Default.name, '#2 环境乙');
        equalValue('local state short name updated', localStateAfter.profile.info_cache.Default.short_name, '#2 环境乙');
        equalValue('local state entry fields preserved', localStateAfter.profile.info_cache.Default.active_time, 123);
        equalValue('local state other profile preserved', JSON.stringify(localStateAfter.profile.info_cache.Other), JSON.stringify(localStateSource.profile.info_cache.Other));
        equalValue('local state last used preserved', localStateAfter.profile.last_used, 'Default');
        equalValue('local state os crypt preserved', localStateAfter.os_crypt.encrypted_key, 'keep');
        equalValue('local state variations preserved', localStateAfter.variations_permanent_country, 'us');
        equalValue('cookies file preserved', fs.readFileSync(cookiesPath, 'utf8'), 'cookie-sentinel-a');
        equalValue('network cookies file preserved', fs.readFileSync(networkCookiesPath, 'utf8'), 'cookie-sentinel-b');

        const preferencesSnapshot = fs.readFileSync(preferencesPath, 'utf8');
        const localStateSnapshot = fs.readFileSync(localStatePath, 'utf8');
        const secondSync = windowManager.syncChromiumProfileDisplayName(userDataDir, '#2 环境乙');
        check('sync is idempotent', secondSync.preferencesUpdated === false && secondSync.localStateUpdated === false && fs.readFileSync(preferencesPath, 'utf8') === preferencesSnapshot && fs.readFileSync(localStatePath, 'utf8') === localStateSnapshot, JSON.stringify(secondSync));

        const noLocalStateDir = path.join(tempRoot, 'profile-b', 'browser_data');
        const createdSync = windowManager.syncChromiumProfileDisplayName(noLocalStateDir, '#7 新建');
        check('sync creates Preferences without Local State', createdSync.preferencesUpdated === true && createdSync.localStateUpdated === false && createdSync.localStatePath === null, JSON.stringify(createdSync));
        const createdPreferencesPath = path.join(noLocalStateDir, 'Default', 'Preferences');
        check('created Preferences has no BOM', !(fs.readFileSync(createdPreferencesPath)[0] === 0xef && fs.readFileSync(createdPreferencesPath)[1] === 0xbb && fs.readFileSync(createdPreferencesPath)[2] === 0xbf));
        equalValue('created Preferences profile name', JSON.parse(fs.readFileSync(createdPreferencesPath, 'utf8')).profile.name, '#7 新建');
        check('missing Local State not created', !fs.existsSync(path.join(noLocalStateDir, 'Local State')));

        equalValue('numbered profile name builder', windowManager.buildNumberedProfileName(3, 'Shop A'), '#3 Shop A');
        equalValue('numbered profile name empty name', windowManager.buildNumberedProfileName(4, ''), '#4');
        equalValue('numbered profile name invalid index', windowManager.buildNumberedProfileName(0, 'Shop'), '#1 Shop');

        const corruptLocalStateDir = path.join(tempRoot, 'profile-corrupt-local-state', 'browser_data');
        fs.mkdirSync(path.join(corruptLocalStateDir, 'Default'), { recursive: true });
        const corruptPrefOriginal = JSON.stringify({ profile: { name: 'Intact Name' } });
        fs.writeFileSync(path.join(corruptLocalStateDir, 'Default', 'Preferences'), corruptPrefOriginal, 'utf8');
        fs.writeFileSync(path.join(corruptLocalStateDir, 'Local State'), '{broken json', 'utf8');
        const corruptLocalStateResult = windowManager.syncChromiumProfileDisplayName(corruptLocalStateDir, '#9 Broken');
        equalValue('corrupt Local State skips preferences update atomically', corruptLocalStateResult.preferencesUpdated, false);
        equalValue('corrupt Local State skips local state update', corruptLocalStateResult.localStateUpdated, false);
        equalValue('corrupt Local State reports skippedReason', corruptLocalStateResult.skippedReason, 'corrupt-json');
        check('corrupt Local State leaves Preferences completely untouched', fs.readFileSync(path.join(corruptLocalStateDir, 'Default', 'Preferences'), 'utf8') === corruptPrefOriginal);
        equalValue('corrupt Local State leaves corrupt Local State untouched', fs.readFileSync(path.join(corruptLocalStateDir, 'Local State'), 'utf8'), '{broken json');

        const corruptPrefDir = path.join(tempRoot, 'profile-corrupt-pref', 'browser_data');
        fs.mkdirSync(path.join(corruptPrefDir, 'Default'), { recursive: true });
        const validLocalStateOriginal = JSON.stringify({ profile: { info_cache: { Default: { name: 'Valid LS' } } } });
        fs.writeFileSync(path.join(corruptPrefDir, 'Default', 'Preferences'), '{broken pref', 'utf8');
        fs.writeFileSync(path.join(corruptPrefDir, 'Local State'), validLocalStateOriginal, 'utf8');
        const corruptPrefResult = windowManager.syncChromiumProfileDisplayName(corruptPrefDir, '#10 Broken');
        equalValue('corrupt Preferences skips updates atomically', corruptPrefResult.preferencesUpdated, false);
        equalValue('corrupt Preferences skips Local State update', corruptPrefResult.localStateUpdated, false);
        check('corrupt Preferences leaves Local State untouched', fs.readFileSync(path.join(corruptPrefDir, 'Local State'), 'utf8') === validLocalStateOriginal);
    } finally {
        fs.rmSync(tempRoot, { recursive: true, force: true });
    }
}

function resolveKernelExecutable() {
    const kernelRoot = 'E:/Users/Administrator/AppData/Local/Programs/外贸指纹浏览器/resources/kernels/fingerprint-chromium-148.0.7778.215-win32-x64';
    const directCandidates = [
        process.env.GEEKEZ_VERIFY_CHROME_PATH,
        'E:/Users/Administrator/AppData/Local/Programs/外贸指纹浏览器/resources/kernels/fingerprint-chromium-148.0.7778.215-win32-x64/ungoogled-chromium_148.0.7778.215-1.1_windows_x64/chrome.exe',
        path.join(kernelRoot, 'chrome.exe'),
        path.join(REPO_ROOT, 'resources', 'kernels', 'fingerprint-chromium-148.0.7778.215-win32-x64', 'ungoogled-chromium_148.0.7778.215-1.1_windows_x64', 'chrome.exe')
    ].filter(Boolean);
    for (const candidate of directCandidates) {
        if (fs.existsSync(candidate)) return candidate;
    }
    const searchRoots = [kernelRoot, path.join(REPO_ROOT, 'resources', 'kernels')];
    for (const searchRoot of searchRoots) {
        if (!fs.existsSync(searchRoot)) continue;
        const stack = [{ directory: searchRoot, depth: 0 }];
        while (stack.length) {
            const current = stack.pop();
            if (current.depth > 4) continue;
            for (const entry of fs.readdirSync(current.directory, { withFileTypes: true })) {
                const fullPath = path.join(current.directory, entry.name);
                if (entry.isDirectory()) stack.push({ directory: fullPath, depth: current.depth + 1 });
                else if (entry.name.toLowerCase() === 'chrome.exe') return fullPath;
            }
        }
    }
    throw new Error('FP Core 148 chrome.exe was not found');
}

function getFreePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const port = server.address().port;
            server.close(() => resolve(port));
        });
    });
}

function runPowerShellFile(scriptText) {
    const scriptPath = path.join(os.tmpdir(), `waimao-window-grid-verify-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.ps1`);
    fs.writeFileSync(scriptPath, scriptText, 'utf8');
    try {
        const execution = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
            windowsHide: true,
            encoding: 'utf8',
            maxBuffer: 16 * 1024 * 1024
        });
        if (execution.error) throw execution.error;
        if (execution.status !== 0) throw new Error(String(execution.stderr || execution.stdout || `exit ${execution.status}`).trim());
        return String(execution.stdout || '').trim();
    } finally {
        try {
            if (fs.existsSync(scriptPath)) fs.unlinkSync(scriptPath);
        } catch (cleanupError) {
            void cleanupError;
        }
    }
}

function readPrimaryWorkArea() {
    const output = runPowerShellFile(`Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
public static class WaimaoVerifyDpiProbe
{
    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();
}
'@
[void][WaimaoVerifyDpiProbe]::SetProcessDPIAware()
Add-Type -AssemblyName System.Windows.Forms
$area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
Write-Output ($area.X.ToString() + ',' + $area.Y.ToString() + ',' + $area.Width.ToString() + ',' + $area.Height.ToString())
`);
    const parts = output.split(',').map(value => Number(value));
    if (parts.length !== 4 || parts.some(value => !Number.isFinite(value))) throw new Error(`Invalid primary work area: ${output}`);
    return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
}

function listTopLevelWindowsSnapshot() {
    const output = runPowerShellFile(`Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class WaimaoVerifyWindowSnapshot
{
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
    public class WindowInfo { public long Hwnd; public uint Pid; public int Left; public int Top; public int Right; public int Bottom; }
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
    public static List<WindowInfo> ListTopLevelWindows()
    {
        List<WindowInfo> windows = new List<WindowInfo>();
        EnumWindows(delegate (IntPtr hWnd, IntPtr lParam)
        {
            if (!IsWindowVisible(hWnd)) return true;
            if (GetWindow(hWnd, 4) != IntPtr.Zero) return true;
            uint pid;
            GetWindowThreadProcessId(hWnd, out pid);
            RECT rect;
            if (!GetWindowRect(hWnd, out rect)) return true;
            if (rect.Right - rect.Left < 80 || rect.Bottom - rect.Top < 80) return true;
            WindowInfo info = new WindowInfo();
            info.Hwnd = hWnd.ToInt64();
            info.Pid = pid;
            info.Left = rect.Left;
            info.Top = rect.Top;
            info.Right = rect.Right;
            info.Bottom = rect.Bottom;
            windows.Add(info);
            return true;
        }, IntPtr.Zero);
        return windows;
    }
}
'@
$list = [WaimaoVerifyWindowSnapshot]::ListTopLevelWindows()
$items = @($list | ForEach-Object { [pscustomobject]@{ hwnd = [long]$_.Hwnd; pid = [int]$_.Pid; x = [int]$_.Left; y = [int]$_.Top; width = [int]($_.Right - $_.Left); height = [int]($_.Bottom - $_.Top) } })
Write-Output (ConvertTo-Json -InputObject $items -Depth 4 -Compress)
`);
    const parsed = JSON.parse(output || '[]');
    return Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
}

function minimizeWindowHandle(hwnd) {
    const output = runPowerShellFile(`Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class WaimaoVerifyWindowMinimize
{
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
}
'@
[void][WaimaoVerifyWindowMinimize]::ShowWindow([IntPtr]${hwnd}, 6)
Start-Sleep -Milliseconds 250
Write-Output ([WaimaoVerifyWindowMinimize]::IsIconic([IntPtr]${hwnd}))
`);
    return output.trim().toLowerCase().includes('true');
}

function readProcessSnapshot() {
    const execution = spawnSync('tasklist', ['/FO', 'CSV', '/NH'], {
        windowsHide: true,
        encoding: 'latin1',
        maxBuffer: 16 * 1024 * 1024
    });
    if (execution.error) throw execution.error;
    const processes = [];
    for (const line of String(execution.stdout || '').split(/\r?\n/)) {
        const match = /^"([^"]+)","(\d+)"/.exec(line.trim());
        if (!match) continue;
        processes.push({ name: match[1].toLowerCase(), pid: Number(match[2]) });
    }
    return processes;
}

function processPidSet(processes, names) {
    return new Set(processes.filter(item => names.includes(item.name)).map(item => item.pid));
}

function connectCdp(webSocketUrl) {
    return new Promise((resolve, reject) => {
        const socket = new WebSocket(webSocketUrl);
        let nextId = 1;
        const pending = new Map();
        let opened = false;
        socket.addEventListener('message', (event) => {
            let message;
            try {
                const raw = typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString('utf8');
                message = JSON.parse(raw);
            } catch (error) {
                return;
            }
            if (message.id && pending.has(message.id)) {
                const request = pending.get(message.id);
                pending.delete(message.id);
                if (message.error) request.reject(new Error(message.error.message || JSON.stringify(message.error)));
                else request.resolve(message.result);
            }
        });
        socket.addEventListener('close', () => {
            for (const request of pending.values()) request.reject(new Error('CDP connection closed'));
            pending.clear();
            if (!opened) reject(new Error('CDP connection closed before open'));
        });
        socket.addEventListener('error', () => {
            if (!opened) reject(new Error('CDP connection failed'));
        });
        socket.addEventListener('open', () => {
            opened = true;
            resolve({
                send(method, params = {}, sessionId) {
                    const id = nextId++;
                    const body = { id, method, params };
                    if (sessionId) body.sessionId = sessionId;
                    const response = new Promise((res, rej) => pending.set(id, { resolve: res, reject: rej }));
                    socket.send(JSON.stringify(body));
                    return response;
                },
                close() {
                    try {
                        socket.close();
                    } catch (error) {
                        void error;
                    }
                }
            });
        });
    });
}

async function fetchJson(url, timeoutMs = 3000) {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return await response.json();
}

async function evaluateCdp(connection, expression, { awaitPromise = true, sessionId } = {}) {
    const result = await connection.send('Runtime.evaluate', {
        expression,
        awaitPromise,
        returnByValue: true
    }, sessionId);
    if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'CDP evaluation failed');
    }
    return result.result?.value;
}

async function waitForValue(producer, timeoutMs, intervalMs, label) {
    const deadline = Date.now() + timeoutMs;
    let lastError = null;
    while (Date.now() < deadline) {
        try {
            const value = await producer();
            if (value) return value;
        } catch (error) {
            lastError = error;
        }
        await sleep(intervalMs);
    }
    throw new Error(`Timeout waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

function writeGuardExtension(extensionDirectory, options) {
    fs.mkdirSync(extensionDirectory, { recursive: true });
    const guardConfig = {
        profileId: options.profileId,
        apiPort: options.apiPort,
        apiToken: 'A'.repeat(43),
        snapshotRevision: 'verify-revision',
        humanTypingSpeed: 'normal',
        windowIndex: options.windowIndex,
        profileName: options.profileName
    };
    const manifest = {
        manifest_version: 3,
        name: '外贸指纹浏览器守护',
        version: '1.3.1',
        description: 'Privacy & Password Protection',
        permissions: ['storage', 'activeTab', 'contextMenus', 'clipboardRead'],
        host_permissions: ['http://127.0.0.1/*', 'http://localhost/*'],
        background: { service_worker: 'background.js' },
        content_scripts: [
            {
                matches: ['<all_urls>'],
                js: ['content.js'],
                run_at: 'document_start',
                all_frames: true,
                match_about_blank: true,
                match_origin_as_fallback: true,
                world: 'MAIN'
            },
            {
                matches: ['<all_urls>'],
                js: ['content_pw.js'],
                run_at: 'document_idle',
                all_frames: false,
                match_about_blank: true,
                match_origin_as_fallback: true,
                world: 'ISOLATED'
            },
            {
                matches: ['<all_urls>'],
                js: ['content-human-typing.js'],
                run_at: 'document_idle',
                all_frames: true,
                match_about_blank: true,
                match_origin_as_fallback: true,
                world: 'ISOLATED'
            }
        ],
        action: { default_popup: 'popup.html', default_title: '外贸指纹浏览器守护' }
    };
    fs.writeFileSync(path.join(extensionDirectory, 'guard-config.json'), JSON.stringify(guardConfig, null, 2), 'utf8');
    fs.writeFileSync(path.join(extensionDirectory, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    fs.writeFileSync(path.join(extensionDirectory, 'background.js'), fs.readFileSync(path.join(GUARD_DIR, 'background.js'), 'utf8'), 'utf8');
    fs.writeFileSync(path.join(extensionDirectory, 'popup.html'), fs.readFileSync(path.join(GUARD_DIR, 'popup.html'), 'utf8'), 'utf8');
    fs.writeFileSync(path.join(extensionDirectory, 'popup.js'), fs.readFileSync(path.join(GUARD_DIR, 'popup.js'), 'utf8'), 'utf8');
    fs.writeFileSync(path.join(extensionDirectory, 'content-human-typing.js'), fs.readFileSync(path.join(GUARD_DIR, 'content-human-typing.js'), 'utf8'), 'utf8');
    fs.writeFileSync(path.join(extensionDirectory, 'content_pw.js'), fs.readFileSync(path.join(GUARD_DIR, 'content-passwords.js'), 'utf8'), 'utf8');
    fs.writeFileSync(path.join(extensionDirectory, 'content.js'), 'void 0;\n', 'utf8');
}

function startProbeServer() {
    return new Promise((resolve, reject) => {
        const server = http.createServer((request, response) => {
            if (request.method === 'POST') {
                request.resume();
                response.writeHead(200, { 'Content-Type': 'application/json' });
                response.end(JSON.stringify({ success: true, passwords: [] }));
                return;
            }
            response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            response.end('<!DOCTYPE html><html><head><meta charset="utf-8"><title>probe</title></head><body><div id="probe">probe-ok</div></body></html>');
        });
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
    });
}

function spawnKernelWindow(options) {
    const child = spawn(options.executablePath, options.args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: false
    });
    const logs = [];
    const capture = (chunk) => {
        for (const line of String(chunk || '').split(/\r?\n/)) {
            const trimmed = line.trim();
            if (trimmed && logs.length < 4000) logs.push(trimmed);
        }
    };
    child.stdout?.on('data', capture);
    child.stderr?.on('data', capture);
    return { child, logs };
}

function readChromeDebugLog(userDataDir) {
    const debugLogPath = path.join(userDataDir, 'chrome_debug.log');
    return fs.existsSync(debugLogPath) ? fs.readFileSync(debugLogPath, 'utf8') : '';
}

async function runRealKernelTest(state) {
    const executablePath = resolveKernelExecutable();
    check('FP Core 148 executable exists', fs.existsSync(executablePath), executablePath);
    const workArea = readPrimaryWorkArea();
    check('primary work area is usable', workArea.width >= 800 && workArea.height >= 500, JSON.stringify(workArea));
    const probe = await startProbeServer();
    state.server = probe.server;
    state.tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'geekez-window-grid-real-'));
    const probeUrl = `http://127.0.0.1:${probe.port}/probe`;
    const profileDefinitions = [
        { profileId: 'verify-alpha', windowIndex: 1, profileName: '环境甲', displayName: '#1 环境甲', expectedColor: '#2563eb' },
        { profileId: 'verify-beta', windowIndex: 2, profileName: '环境乙', displayName: '#2 环境乙', expectedColor: '#059669' }
    ];
    const runtimes = [];
    for (const [index, definition] of profileDefinitions.entries()) {
        const profileDirectory = path.join(state.tempRoot, definition.profileId);
        const userDataDir = path.join(profileDirectory, 'browser_data');
        fs.mkdirSync(path.join(userDataDir, 'Default'), { recursive: true });
        fs.writeFileSync(path.join(userDataDir, 'Default', 'Preferences'), JSON.stringify({
            profile: { name: definition.profileName, exit_type: 'Normal', exited_cleaned: true, exited_cleanly: true },
            geekezVerifyKeep: definition.profileId
        }), 'utf8');
        fs.writeFileSync(path.join(userDataDir, 'Local State'), JSON.stringify({
            profile: { info_cache: { Default: { name: definition.profileName, short_name: definition.profileName, active_time: 1 } }, last_used: 'Default' },
            geekezVerifyLocalState: definition.profileId
        }), 'utf8');
        const syncResult = windowManager.syncChromiumProfileDisplayName(userDataDir, windowManager.buildNumberedProfileName(definition.windowIndex, definition.profileName));
        check(`real profile ${definition.windowIndex} display name synced`, syncResult.displayName === definition.displayName && syncResult.preferencesUpdated === true && syncResult.localStateUpdated === true, JSON.stringify(syncResult));
        const preferencesAfterSync = JSON.parse(fs.readFileSync(path.join(userDataDir, 'Default', 'Preferences'), 'utf8'));
        const localStateAfterSync = JSON.parse(fs.readFileSync(path.join(userDataDir, 'Local State'), 'utf8'));
        equalValue(`real preferences name ${definition.windowIndex}`, preferencesAfterSync.profile.name, definition.displayName);
        equalValue(`real preferences extra field ${definition.windowIndex}`, preferencesAfterSync.geekezVerifyKeep, definition.profileId);
        equalValue(`real local state name ${definition.windowIndex}`, localStateAfterSync.profile.info_cache.Default.name, definition.displayName);
        equalValue(`real local state extra field ${definition.windowIndex}`, localStateAfterSync.geekezVerifyLocalState, definition.profileId);
        const extensionDirectory = path.join(profileDirectory, 'extension');
        writeGuardExtension(extensionDirectory, {
            profileId: definition.profileId,
            apiPort: probe.port,
            windowIndex: definition.windowIndex,
            profileName: definition.profileName
        });
        const debugPort = await getFreePort();
        const initialX = 40 + index * 90;
        const initialY = 40 + index * 60;
        const args = [
            `--user-data-dir=${userDataDir}`,
            '--no-first-run',
            '--no-default-browser-check',
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-session-crashed-bubble',
            '--disable-background-networking',
            '--no-proxy-server',
            `--disable-extensions-except=${extensionDirectory}`,
            `--load-extension=${extensionDirectory}`,
            `--window-size=860,640`,
            `--window-position=${initialX},${initialY}`,
            `--remote-debugging-port=${debugPort}`,
            '--remote-allow-origins=*',
            '--enable-logging=stderr',
            '--log-level=2',
            probeUrl
        ];
        const spawned = spawnKernelWindow({ executablePath, args });
        state.processes.push({ pid: spawned.child.pid, child: spawned.child, definition, logs: spawned.logs, userDataDir });
        runtimes.push({
            definition,
            userDataDir,
            extensionDirectory,
            debugPort,
            child: spawned.child,
            logs: spawned.logs,
            target: { profileId: definition.profileId, windowIndex: definition.windowIndex, pid: spawned.child.pid }
        });
    }

    for (const runtime of runtimes) {
        const cdpReady = await waitForValue(async () => {
            const list = await fetchJson(`http://127.0.0.1:${runtime.debugPort}/json/list`, 2000).catch(() => null);
            if (!Array.isArray(list)) return null;
            const pageTarget = list.find(target => target.type === 'page' && String(target.url || '').startsWith(probeUrl));
            const workerTarget = list.find(target => target.type === 'service_worker' && String(target.url || '').includes('/background.js'));
            if (!pageTarget || !workerTarget) return null;
            const pageConnection = await connectCdp(pageTarget.webSocketDebuggerUrl);
            let pageReady = null;
            try {
                pageReady = await evaluateCdp(pageConnection, 'document.readyState === "complete" && location.href.startsWith("' + probeUrl + '") && Boolean(document.getElementById("probe"))');
            } finally {
                pageConnection.close();
            }
            if (!pageReady) return null;
            return { pageTarget, workerTarget };
        }, 45000, 350, `real kernel CDP ${runtime.definition.windowIndex}`);
        const measuredReady = await waitForValue(async () => {
            const measured = windowManager.measureProfileWindows([runtime.target]);
            return measured[0]?.found && measured[0].hwnd > 0 ? measured[0] : null;
        }, 30000, 900, `real kernel hwnd ${runtime.definition.windowIndex}`);
        runtime.ready = { measured: measuredReady, ...cdpReady };
        check(`real kernel window ${runtime.definition.windowIndex} found`, measuredReady.found && measuredReady.hwnd > 0, JSON.stringify(measuredReady));
        if (!measuredReady.iconic) {
            check(`real kernel window ${runtime.definition.windowIndex} has visible dimensions`, measuredReady.rect.width >= 300 && measuredReady.rect.height >= 200, JSON.stringify(measuredReady.rect));
        }
        runtime.hwnd = measuredReady.hwnd;
    }

    const pageProbeResults = [];
    const badgeResults = [];
    for (const runtime of runtimes) {
        const list = await fetchJson(`http://127.0.0.1:${runtime.debugPort}/json/list`, 3000);
        const pageTarget = list.find(target => target.type === 'page' && String(target.url || '').startsWith(probeUrl));
        const workerTarget = list.find(target => target.type === 'service_worker' && String(target.url || '').includes('/background.js'));
        check(`extension service worker present ${runtime.definition.windowIndex}`, Boolean(workerTarget), JSON.stringify(list.map(target => ({ type: target.type, url: target.url }))));
        const pageConnection = await connectCdp(pageTarget.webSocketDebuggerUrl);
        try {
            const pageProbe = await evaluateCdp(pageConnection, `(() => {
                const ownKeys = Object.getOwnPropertyNames(window);
                const guardKeys = ownKeys.filter(key => /geekez|waimao|watermark|guard/i.test(key));
                const watermarkNodes = document.querySelectorAll('#geekez-watermark, [id*="geekez" i], [class*="geekez" i]').length;
                const nativeChecks = [
                    ['Element.setAttribute', Element.prototype.setAttribute],
                    ['Element.attachShadow', Element.prototype.attachShadow],
                    ['HTMLCanvasElement.toDataURL', HTMLCanvasElement.prototype.toDataURL],
                    ['Document.querySelector', Document.prototype.querySelector],
                    ['Navigator.webdriver', Object.getOwnPropertyDescriptor(Navigator.prototype, 'webdriver')?.get]
                ];
                const patched = nativeChecks.filter(([, fn]) => typeof fn === 'function' && !/\\[native code\\]/.test(Function.prototype.toString.call(fn))).map(([name]) => name);
                return {
                    url: location.href,
                    readyState: document.readyState,
                    watermarkNodes,
                    guardKeys,
                    patched,
                    probeText: document.getElementById('probe')?.textContent || '',
                    bodyChildCount: document.body ? document.body.children.length : -1,
                    windowName: window.name
                };
            })()`);
            pageProbeResults.push({ windowIndex: runtime.definition.windowIndex, ...pageProbe });
            check(`page ${runtime.definition.windowIndex} has zero watermark DOM`, pageProbe.watermarkNodes === 0, JSON.stringify(pageProbe));
            check(`page ${runtime.definition.windowIndex} has zero window pollution`, pageProbe.guardKeys.length === 0 && pageProbe.windowName === '', JSON.stringify(pageProbe));
            check(`page ${runtime.definition.windowIndex} has zero prototype tampering`, pageProbe.patched.length === 0, JSON.stringify(pageProbe));
            equalValue(`page ${runtime.definition.windowIndex} content intact`, pageProbe.probeText, 'probe-ok');
            equalValue(`page ${runtime.definition.windowIndex} body child count intact`, pageProbe.bodyChildCount, 1);
        } finally {
            pageConnection.close();
        }
        const workerConnection = await connectCdp(workerTarget.webSocketDebuggerUrl);
        try {
            const badge = await evaluateCdp(workerConnection, `(async () => {
                const manifest = chrome.runtime.getManifest();
                const configResponse = await fetch(chrome.runtime.getURL('guard-config.json'), { cache: 'no-store' });
                const config = await configResponse.json();
                const badgeText = await chrome.action.getBadgeText({});
                const badgeColor = await chrome.action.getBadgeBackgroundColor({});
                const title = await chrome.action.getTitle({});
                return {
                    manifestAction: manifest.action || null,
                    manifestBackground: manifest.background || null,
                    manifestPermissions: manifest.permissions || [],
                    badgeText,
                    badgeColor,
                    title,
                    configWindowIndex: config.windowIndex,
                    configProfileName: config.profileName,
                    lastError: chrome.runtime.lastError ? chrome.runtime.lastError.message : ''
                };
            })()`);
            badgeResults.push({ windowIndex: runtime.definition.windowIndex, ...badge });
            equalValue(`badge text window ${runtime.definition.windowIndex}`, badge.badgeText, `#${runtime.definition.windowIndex}`);
            equalValue(`badge title window ${runtime.definition.windowIndex}`, badge.title, `#${runtime.definition.windowIndex} · ${runtime.definition.profileName}`);
            check(`badge color window ${runtime.definition.windowIndex} configured`, Boolean(badge.badgeColor), JSON.stringify(badge));
            check(`badge config window ${runtime.definition.windowIndex} synced`, badge.configWindowIndex === runtime.definition.windowIndex && badge.configProfileName === runtime.definition.profileName, JSON.stringify(badge));
            const rawColor = Array.isArray(badge.badgeColor)
                ? badge.badgeColor
                : badge.badgeColor && Array.isArray(badge.badgeColor.color)
                    ? badge.badgeColor.color
                    : null;
            const colorText = rawColor
                ? '#' + rawColor.slice(0, 3).map(value => Number(value).toString(16).padStart(2, '0')).join('')
                : typeof badge.badgeColor === 'object' && badge.badgeColor
                    ? String(badge.badgeColor.color || JSON.stringify(badge.badgeColor))
                    : String(badge.badgeColor);
            equalValue(`badge color matches palette window ${runtime.definition.windowIndex}`, colorText.toLowerCase(), runtime.definition.expectedColor);
            check(`manifest action window ${runtime.definition.windowIndex}`, badge.manifestAction && badge.manifestAction.default_popup === 'popup.html' && Boolean(badge.manifestAction.default_title), JSON.stringify(badge.manifestAction));
            check(`manifest background window ${runtime.definition.windowIndex}`, badge.manifestBackground && badge.manifestBackground.service_worker === 'background.js', JSON.stringify(badge.manifestBackground));
            check(`manifest permissions window ${runtime.definition.windowIndex} omit dnr`, !badge.manifestPermissions.includes('declarativeNetRequest') && badge.manifestPermissions.includes('storage') && badge.manifestPermissions.includes('activeTab'), JSON.stringify(badge.manifestPermissions));
            check(`service worker window ${runtime.definition.windowIndex} no runtime lastError`, badge.lastError === '', badge.lastError);
        } finally {
            workerConnection.close();
        }
        const extensionIdMatch = /^chrome-extension:\/\/([^/]+)\//.exec(String(workerTarget.url || ''));
        check(`extension id parsed ${runtime.definition.windowIndex}`, Boolean(extensionIdMatch), String(workerTarget.url || ''));
        runtime.extensionId = extensionIdMatch ? extensionIdMatch[1] : '';
    }

    for (const runtime of runtimes) {
        const browserVersion = await fetchJson(`http://127.0.0.1:${runtime.debugPort}/json/version`, 3000);
        const browserConnection = await connectCdp(browserVersion.webSocketDebuggerUrl);
        let popupTargetId = '';
        let popupProbe = null;
        try {
            const created = await browserConnection.send('Target.createTarget', { url: `chrome-extension://${runtime.extensionId}/popup.html` });
            popupTargetId = created.targetId;
            const popupTarget = await waitForValue(async () => {
                const list = await fetchJson(`http://127.0.0.1:${runtime.debugPort}/json/list`, 1500);
                return list.find(target => target.type === 'page' && String(target.url || '').includes('/popup.html'));
            }, 10000, 250, `popup target ${runtime.definition.windowIndex}`);
            const popupConnection = await connectCdp(popupTarget.webSocketDebuggerUrl);
            try {
                popupProbe = await waitForValue(async () => {
                    return await evaluateCdp(popupConnection, `(() => {
                        const badge = document.getElementById('windowBadge');
                        const name = document.getElementById('windowProfileName');
                        const status = document.getElementById('windowProfileStatus');
                        if (!badge || badge.hidden || !status || status.hidden) return null;
                        return {
                            badge: badge.textContent,
                            name: name ? name.textContent : '',
                            status: status.textContent,
                            listViewPresent: Boolean(document.getElementById('listView'))
                        };
                    })()`);
                }, 10000, 250, `popup content ${runtime.definition.windowIndex}`);
            } finally {
                popupConnection.close();
            }
            await browserConnection.send('Target.closeTarget', { targetId: popupTargetId }).catch(() => { });
        } finally {
            browserConnection.close();
        }
        equalValue(`popup badge window ${runtime.definition.windowIndex}`, popupProbe.badge, `#${runtime.definition.windowIndex}`);
        equalValue(`popup profile name window ${runtime.definition.windowIndex}`, popupProbe.name, runtime.definition.profileName);
        check(`popup status window ${runtime.definition.windowIndex}`, popupProbe.status.includes('运行中') && popupProbe.listViewPresent, JSON.stringify(popupProbe));
    }

    for (const runtime of runtimes) {
        const logText = [runtime.logs.join('\n'), readChromeDebugLog(runtime.userDataDir)].join('\n');
        const criticalLines = logText.split(/\r?\n/).filter(line => {
            if (!line.trim()) return false;
            const lower = line.toLowerCase();
            const isExtensionLog = lower.includes('manifest') || lower.includes('service worker') || lower.includes('service_worker') || lower.includes('failed to load extension') || lower.includes('unable to load extension') || lower.includes(runtime.extensionDirectory.toLowerCase());
            return isExtensionLog && /(error|failed|invalid|unable|exception|refused|denied)/i.test(lower);
        });
        runtime.criticalLogLines = criticalLines;
        check(`no manifest or service worker error window ${runtime.definition.windowIndex}`, criticalLines.length === 0, criticalLines.slice(0, 5).join(' | '));
    }

    const dynamicTargets = runtimes.map(runtime => runtime.target);
    const beforeWindows = await new Promise(resolve => setTimeout(() => resolve(listTopLevelWindowsSnapshot()), 300));
    const beforeMeasure = windowManager.measureProfileWindows(dynamicTargets);
    check('before arrange both windows measured', beforeMeasure.every(item => item.found && item.hwnd > 0), JSON.stringify(beforeMeasure));
    const layoutGap = 32;
    const layoutRects = windowManager.computeGridLayout(2, workArea, { cols: 'auto', gap: layoutGap, scaleFactor: 1 });
    const arrangeResult = windowManager.arrangeRunningWindows(dynamicTargets, layoutRects);
    check('arrange reports both windows arranged', arrangeResult.arrangedCount === 2 && arrangeResult.missingCount === 0 && arrangeResult.failedCount === 0 && arrangeResult.windows.length === 2, JSON.stringify(arrangeResult));
    const targetHwndSet = new Set(arrangeResult.windows.map(item => item.hwnd));
    const afterMeasure = await waitForValue(async () => {
        const measured = windowManager.measureProfileWindows(dynamicTargets);
        return measured.every(item => item.found && item.hwnd > 0) ? measured : null;
    }, 5000, 150, 'post arrange measurement');
    const afterWindows = await new Promise(resolve => setTimeout(() => resolve(listTopLevelWindowsSnapshot()), 300));
    const arrangedWindows = [];
    for (const item of arrangeResult.windows) {
        const targetLayout = layoutRects[item.windowIndex - 1];
        const measured = afterMeasure.find(entry => entry.windowIndex === item.windowIndex);
        const maxError = Math.max(
            Math.abs(item.afterRect.x - targetLayout.x),
            Math.abs(item.afterRect.y - targetLayout.y),
            Math.abs(item.afterRect.width - targetLayout.width),
            Math.abs(item.afterRect.height - targetLayout.height),
            Math.abs(measured.rect.x - targetLayout.x),
            Math.abs(measured.rect.y - targetLayout.y),
            Math.abs(measured.rect.width - targetLayout.width),
            Math.abs(measured.rect.height - targetLayout.height)
        );
        check(`arranged window ${item.windowIndex} found`, item.found === true && item.hwnd > 0, JSON.stringify(item));
        check(`arranged window ${item.windowIndex} matches target within shadow tolerance`, maxError <= 24, `error=${maxError} target=${JSON.stringify(targetLayout)} after=${JSON.stringify(item.afterRect)} measured=${JSON.stringify(measured.rect)}`);
        check(`arranged window ${item.windowIndex} measurement matches arrange result`, Math.abs(measured.rect.x - item.afterRect.x) <= 4 && Math.abs(measured.rect.y - item.afterRect.y) <= 4 && Math.abs(measured.rect.width - item.afterRect.width) <= 4 && Math.abs(measured.rect.height - item.afterRect.height) <= 4, JSON.stringify({ arrange: item.afterRect, measured: measured.rect }));
        check(`arranged window ${item.windowIndex} non iconic`, measured.iconic === false, JSON.stringify(measured));
        arrangedWindows.push({
            profileId: item.profileId,
            windowIndex: item.windowIndex,
            hwnd: item.hwnd,
            beforeRect: item.beforeRect,
            afterRect: item.afterRect,
            measuredRect: measured.rect,
            targetRect: targetLayout,
            maxError
        });
    }
    const alphaArranged = arrangedWindows.find(item => item.windowIndex === 1);
    const betaArranged = arrangedWindows.find(item => item.windowIndex === 2);
    check('arranged windows are non-overlapping', alphaArranged && betaArranged && !screenRectsOverlap(alphaArranged.measuredRect, betaArranged.measuredRect), JSON.stringify(arrangedWindows));
    check('window 1 placed left of window 2', alphaArranged && betaArranged && alphaArranged.measuredRect.x < betaArranged.measuredRect.x, JSON.stringify(arrangedWindows));
    const untouchedWindowChanges = [];
    const beforeByHwnd = new Map(beforeWindows.map(item => [item.hwnd, item]));
    for (const windowInfo of afterWindows) {
        if (targetHwndSet.has(windowInfo.hwnd)) continue;
        const previous = beforeByHwnd.get(windowInfo.hwnd);
        if (!previous) continue;
        if (previous.x !== windowInfo.x || previous.y !== windowInfo.y || previous.width !== windowInfo.width || previous.height !== windowInfo.height || previous.pid !== windowInfo.pid) {
            untouchedWindowChanges.push({ hwnd: windowInfo.hwnd, before: previous, after: windowInfo });
        }
    }
    check('arrange leaves all other system windows untouched', untouchedWindowChanges.length === 0, JSON.stringify(untouchedWindowChanges));

    const alphaTarget = dynamicTargets.find(target => target.windowIndex === 1);
    const minimized = minimizeWindowHandle(alphaArranged.hwnd);
    check('window 1 minimized for focus test', minimized === true, String(minimized));
    const minimizedMeasure = await waitForValue(async () => {
        const measured = windowManager.measureProfileWindows([alphaTarget]);
        return measured[0]?.iconic ? measured[0] : null;
    }, 5000, 150, 'minimized window measurement');
    check('window 1 measured as iconic after minimize', minimizedMeasure.iconic === true, JSON.stringify(minimizedMeasure));
    const centerRect = windowManager.computeCenterLayout(workArea, { scaleFactor: 1 });
    const focusResult = windowManager.focusProfileWindow(alphaTarget, centerRect);
    const focusAfterMeasure = await waitForValue(async () => {
        const measured = windowManager.measureProfileWindows([alphaTarget]);
        return measured[0]?.found && !measured[0].iconic ? measured[0] : null;
    }, 5000, 150, 'focused window measurement');
    const focusMaxError = Math.max(
        Math.abs(focusResult.afterRect.x - centerRect.x),
        Math.abs(focusResult.afterRect.y - centerRect.y),
        Math.abs(focusResult.afterRect.width - centerRect.width),
        Math.abs(focusResult.afterRect.height - centerRect.height),
        Math.abs(focusAfterMeasure.rect.x - centerRect.x),
        Math.abs(focusAfterMeasure.rect.y - centerRect.y),
        Math.abs(focusAfterMeasure.rect.width - centerRect.width),
        Math.abs(focusAfterMeasure.rect.height - centerRect.height)
    );
    check('focus restores minimized window', focusResult.found === true && focusResult.wasIconic === true && focusResult.isIconicAfter === false && focusAfterMeasure.iconic === false, JSON.stringify({ focusResult, focusAfterMeasure }));
    check('focus brings window to foreground', focusResult.focused === true, JSON.stringify(focusResult));
    check('focus centers window within tolerance', focusResult.centered === true && focusMaxError <= 24, `error=${focusMaxError} target=${JSON.stringify(centerRect)} after=${JSON.stringify(focusResult.afterRect)} measured=${JSON.stringify(focusAfterMeasure.rect)}`);

    const preferencesCheck = runtimes.map(runtime => {
        const preferences = JSON.parse(fs.readFileSync(path.join(runtime.userDataDir, 'Default', 'Preferences'), 'utf8'));
        const localStateExists = fs.existsSync(path.join(runtime.userDataDir, 'Local State'));
        const localState = localStateExists ? JSON.parse(fs.readFileSync(path.join(runtime.userDataDir, 'Local State'), 'utf8')) : null;
        return {
            windowIndex: runtime.definition.windowIndex,
            preferencesProfileName: preferences.profile?.name || '',
            localStateProfileName: localState?.profile?.info_cache?.Default?.name || ''
        };
    });
    check('real Chromium keeps numbered profile name after launch', preferencesCheck.every(item => item.preferencesProfileName === `#${item.windowIndex} ${item.windowIndex === 1 ? '环境甲' : '环境乙'}`), JSON.stringify(preferencesCheck));

    return {
        executablePath,
        workArea,
        layoutGap,
        layoutRects,
        arrangedWindows,
        beforeMeasure,
        afterMeasure,
        focus: { centerRect, focusResult, focusAfterMeasure, focusMaxError },
        pageProbeResults,
        badgeResults,
        preferencesCheck,
        untouchedWindowChanges,
        criticalLogs: runtimes.map(runtime => ({ windowIndex: runtime.definition.windowIndex, lines: runtime.criticalLogLines }))
    };
}

function collectProcessTreePids(rootPids) {
    const roots = (Array.isArray(rootPids) ? rootPids : []).filter(pid => Number.isFinite(pid) && pid > 0);
    if (!roots.length) return [];
    const output = runPowerShellFile(`$rows = @(Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId -ErrorAction SilentlyContinue)
$children = @{}
foreach ($row in $rows) {
    $parentId = [int]$row.ParentProcessId
    if (-not $children.ContainsKey($parentId)) {
        $children[$parentId] = New-Object 'System.Collections.Generic.List[int]'
    }
    $children[$parentId].Add([int]$row.ProcessId)
}
$roots = @(${roots.join(',')})
$result = New-Object 'System.Collections.Generic.HashSet[int]'
$queue = New-Object 'System.Collections.Generic.Queue[int]'
foreach ($root in $roots) { $queue.Enqueue([int]$root) }
while ($queue.Count -gt 0) {
    $current = $queue.Dequeue()
    if ($result.Contains($current)) { continue }
    [void]$result.Add($current)
    if ($children.ContainsKey($current)) {
        foreach ($childPid in $children[$current]) { $queue.Enqueue($childPid) }
    }
}
Write-Output (($result | Sort-Object) -join ',')
`);
    return output.split(',').map(value => Number(value.trim())).filter(value => Number.isFinite(value) && value > 0);
}

async function cleanupRealResources(state) {
    if (state.server) {
        await new Promise(resolve => state.server.close(() => resolve()));
        state.server = null;
    }
    const rootPids = state.processes.map(item => item.pid).filter(Boolean);
    const treePids = collectProcessTreePids(rootPids);
    state.cleanupTreePids = treePids;
    for (const processInfo of state.processes) {
        if (!processInfo.pid) continue;
        spawnSync('taskkill', ['/PID', String(processInfo.pid), '/T', '/F'], {
            windowsHide: true,
            encoding: 'latin1'
        });
    }
    const waitDeadline = Date.now() + 8000;
    let remainingTestPids = treePids;
    while (Date.now() < waitDeadline) {
        const snapshot = readProcessSnapshot();
        const alivePids = new Set(snapshot.map(item => item.pid));
        remainingTestPids = treePids.filter(pid => alivePids.has(pid));
        if (remainingTestPids.length === 0) break;
        await sleep(300);
    }
    for (const residualPid of remainingTestPids) {
        spawnSync('taskkill', ['/PID', String(residualPid), '/F'], {
            windowsHide: true,
            encoding: 'latin1'
        });
    }
    if (remainingTestPids.length) await sleep(600);
    if (state.tempRoot) {
        for (let attempt = 0; attempt < 8; attempt += 1) {
            try {
                fs.rmSync(state.tempRoot, { recursive: true, force: true });
                if (!fs.existsSync(state.tempRoot)) break;
            } catch (error) {
                await sleep(400);
            }
        }
    }
    const remaining = readProcessSnapshot();
    const alivePidSet = new Set(remaining.map(item => item.pid));
    const lingeringTestPids = treePids.filter(pid => alivePidSet.has(pid));
    return {
        tempRootRemoved: state.tempRoot ? !fs.existsSync(state.tempRoot) : true,
        lingeringTestPids,
        testPids: rootPids,
        cleanupTreePids: treePids
    };
}

function verifyProcessIsolation(beforeProcesses, afterProcesses, cleanupReport) {
    const trackedNames = ['chrome.exe', 'xray.exe', 'v2rayn.exe'];
    const beforeTracked = processPidSet(beforeProcesses, trackedNames);
    const afterTracked = processPidSet(afterProcesses, trackedNames);
    const missingPreexisting = [...beforeTracked].filter(pid => !afterTracked.has(pid));
    const newRemaining = [...afterTracked].filter(pid => !beforeTracked.has(pid));
    check('cleanup removed all recorded test PIDs', cleanupReport.lingeringTestPids.length === 0, JSON.stringify(cleanupReport));
    check('cleanup removed temporary directory', cleanupReport.tempRootRemoved === true, JSON.stringify(cleanupReport));
    check('other chrome xray and v2rayN processes untouched', missingPreexisting.length === 0, JSON.stringify(missingPreexisting));
    check('no new chrome xray or v2rayN processes remain', newRemaining.length === 0, JSON.stringify(newRemaining));
    return {
        beforeTracked: [...beforeTracked],
        afterTracked: [...afterTracked],
        lingeringTestPids: cleanupReport.lingeringTestPids
    };
}

function extractTranslationKeys(source, startMarker, endMarker) {
    const startIndex = source.indexOf(startMarker);
    assert.notEqual(startIndex, -1, `Translation start not found: ${startMarker}`);
    const endIndex = source.indexOf(endMarker, startIndex);
    assert.notEqual(endIndex, -1, `Translation end not found: ${endMarker}`);
    const block = source.slice(startIndex, endIndex);
    const keys = [];
    const keyPattern = /^\s{4}([A-Za-z0-9_]+):\s*"((?:[^"\\]|\\.)*)"\s*,?\s*$/gm;
    let match;
    while ((match = keyPattern.exec(block)) !== null) keys.push(match[1]);
    return keys;
}

function verifyCompliance() {
    const changedFiles = [
        'electron.vite.config.js',
        'src/main/window-manager.js',
        'src/main/index.js',
        'src/main/guard/background.js',
        'src/main/guard/popup.html',
        'src/main/guard/popup.js',
        'src/preload/index.js',
        'src/renderer/i18n.js',
        'src/renderer/locales/zh-CN.js',
        'src/renderer/src/components/ProfileCard.vue',
        'src/renderer/src/components/ProfileList.vue',
        'src/renderer/src/components/Toolbar.vue',
        'src/renderer/src/services/profile.service.js',
        'src/renderer/src/store/useProfileStore.js',
        'scripts/verify-window-grid.mjs'
    ];
    for (const relativePath of changedFiles) {
        const filePath = path.join(REPO_ROOT, relativePath);
        check(`file exists ${relativePath}`, fs.existsSync(filePath));
        const buffer = fs.readFileSync(filePath);
        check(`no BOM ${relativePath}`, !(buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf));
    }
    const untrackedFiles = ['src/main/window-manager.js', 'scripts/verify-window-grid.mjs'];
    for (const relativePath of untrackedFiles) {
        const source = fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
        const commentLines = source.split(/\r?\n/).filter(line => /^\s*(\/\/|\/\*|\*|<!--)/.test(line));
        equalValue(`zero comment lines in ${relativePath}`, commentLines.length, 0);
    }
    const diffExecution = spawnSync('git', ['diff', '-U0', BASELINE_COMMIT, '--', ...changedFiles.filter(file => !untrackedFiles.includes(file))], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024
    });
    check('git diff against baseline succeeded', diffExecution.status === 0, diffExecution.stderr || '');
    const addedLines = diffExecution.stdout.split(/\r?\n/).filter(line => line.startsWith('+') && !line.startsWith('+++'));
    const addedCommentLines = addedLines.filter(line => /^\+\s*(\/\/|\/\*|\*|<!--)/.test(line));
    equalValue('zero added comment lines in tracked changes', addedCommentLines.length, 0);

    const viteConfigSource = fs.readFileSync(path.join(REPO_ROOT, 'electron.vite.config.js'), 'utf8');
    check('window-manager registered in vite input', viteConfigSource.includes("'window-manager': resolve(__dirname, 'src/main/window-manager.js')"));
    const mainSource = fs.readFileSync(path.join(REPO_ROOT, 'src/main/index.js'), 'utf8');
    check('main imports window-manager', mainSource.includes("const windowManager = require('./window-manager');"));
    check('main exposes required IPC channels', mainSource.includes("ipcMain.handle('get-window-displays'") && mainSource.includes("ipcMain.handle('arrange-profile-windows'") && mainSource.includes("ipcMain.handle('focus-profile-window'"));
    check('main uses dipToScreenRect for mixed-DPI workArea resolution', mainSource.includes('screen.dipToScreenRect') && mainSource.includes('resolveDisplayPhysicalWorkArea'));
    check('main sorts running window targets by windowIndex', mainSource.includes('function buildRunningWindowTargets()') && mainSource.includes('.sort((left, right) => left.windowIndex - right.windowIndex)'));
    check('main writes guard config window identity', mainSource.includes('windowIndex: Number.isInteger(options.windowIndex)') && mainSource.includes('profileName: String(profileName || \'\')'));
    check('main syncs chromium profile display name before launch', mainSource.includes('windowManager.syncChromiumProfileDisplayName(') && mainSource.includes('windowManager.buildNumberedProfileName(profileWindowIndex, profile.name)'));
    check('main guard manifest action keeps popup and title', mainSource.includes('action: { default_popup: "popup.html", default_title: "外贸指纹浏览器守护" }'));
    check('main keeps guard permissions minimal', mainSource.includes('permissions: ["storage", "activeTab"]') && !mainSource.includes('declarativeNetRequest'));
    const backgroundSource = fs.readFileSync(path.join(GUARD_DIR, 'background.js'), 'utf8');
    check('guard background applies action badge APIs', backgroundSource.includes('chrome.action.setBadgeText') && backgroundSource.includes('chrome.action.setBadgeBackgroundColor') && backgroundSource.includes('chrome.action.setTitle'));
    check('guard background has no DOM injection', !backgroundSource.includes('document.') && !backgroundSource.includes('chrome.scripting') && !backgroundSource.includes('insertCSS'));
    const popupHtmlSource = fs.readFileSync(path.join(GUARD_DIR, 'popup.html'), 'utf8');
    const popupScriptSource = fs.readFileSync(path.join(GUARD_DIR, 'popup.js'), 'utf8');
    check('guard popup shows badge and profile name without credentials', popupHtmlSource.includes('id="windowBadge"') && popupHtmlSource.includes('id="windowProfileName"') && popupHtmlSource.includes('id="windowProfileStatus"') && popupScriptSource.includes('windowIndex') && popupScriptSource.includes('profileName'));
    check('guard popup keeps password manager baseline', popupHtmlSource.includes('id="listView"') && popupHtmlSource.includes('id="passkeyView"'));

    const preloadSource = fs.readFileSync(path.join(REPO_ROOT, 'src/preload/index.js'), 'utf8');
    check('preload exposes window grid methods', preloadSource.includes("getWindowDisplays: () => ipcRenderer.invoke('get-window-displays')") && preloadSource.includes("arrangeProfileWindows: (payload) => ipcRenderer.invoke('arrange-profile-windows', payload)") && preloadSource.includes("focusProfileWindow: (payload) => ipcRenderer.invoke('focus-profile-window', payload)"));
    const toolbarSource = fs.readFileSync(path.join(REPO_ROOT, 'src/renderer/src/components/Toolbar.vue'), 'utf8');
    check('toolbar exposes arrangement actions', toolbarSource.includes('data-action="window-arrange-menu"') && toolbarSource.includes('data-action="arrange-grid-auto"') && toolbarSource.includes('data-action="arrange-grid-2"') && toolbarSource.includes('data-action="arrange-grid-3"') && toolbarSource.includes('data-action="arrange-cascade"') && toolbarSource.includes('data-action="window-arrange-display"'));
    const listSource = fs.readFileSync(path.join(REPO_ROOT, 'src/renderer/src/components/ProfileList.vue'), 'utf8');
    const cardSource = fs.readFileSync(path.join(REPO_ROOT, 'src/renderer/src/components/ProfileCard.vue'), 'utf8');
    check('profile list badge triggers focus and center entry', listSource.includes('data-action="focus-window-badge"') && listSource.includes('data-action="center-profile-window"') && listSource.includes('handleFocusProfileWindow'));
    check('profile card badge triggers focus and center entry', cardSource.includes('data-action="focus-window-badge"') && cardSource.includes('data-action="center-profile-window"') && cardSource.includes('handleFocusWindow'));

    const enKeys = extractTranslationKeys(fs.readFileSync(path.join(REPO_ROOT, 'src/renderer/i18n.js'), 'utf8'), 'const enTranslations = {', '\n};');
    const zhKeys = extractTranslationKeys(fs.readFileSync(path.join(REPO_ROOT, 'src/renderer/locales/zh-CN.js'), 'utf8'), 'window.zhCN = {', '\n};');
    equalValue('i18n key count symmetric', enKeys.length, zhKeys.length);
    equalValue('i18n windowGrid keys appended at end en', enKeys.slice(-21).every(key => key.startsWith('windowGrid')), true);
    equalValue('i18n windowGrid keys appended at end zh', zhKeys.slice(-21).every(key => key.startsWith('windowGrid')), true);
    const enGridKeys = enKeys.filter(key => key.startsWith('windowGrid'));
    const zhGridKeys = zhKeys.filter(key => key.startsWith('windowGrid'));
    check('i18n windowGrid key sets symmetric', enGridKeys.length === zhGridKeys.length && enGridKeys.every((key, index) => key === zhGridKeys[index]), `${enGridKeys.length} vs ${zhGridKeys.length}`);
    check('i18n no duplicate windowGrid keys', new Set(enGridKeys).size === enGridKeys.length && new Set(zhGridKeys).size === zhGridKeys.length);

    const settingsStoreSource = fs.readFileSync(path.join(REPO_ROOT, 'src/renderer/src/store/useSettingsStore.js'), 'utf8');
    const profileServiceSource = fs.readFileSync(path.join(REPO_ROOT, 'src/renderer/src/services/profile.service.js'), 'utf8');
    check('watermark default stays off in renderer', settingsStoreSource.includes("watermarkStyle: 'off'") && profileServiceSource.includes("|| 'off'"), '');
    check('main watermark default resolvers preserved', mainSource.split("watermarkStyle === 'banner' || watermarkStyle === 'enhanced' ? watermarkStyle : 'off'").length - 1 === 2);

    const syntaxTargets = [
        { file: 'src/main/window-manager.js', module: false },
        { file: 'src/main/guard/background.js', module: false },
        { file: 'src/main/guard/popup.js', module: false },
        { file: 'src/preload/index.js', module: false },
        { file: 'src/main/index.js', module: true },
        { file: 'src/renderer/src/services/profile.service.js', module: true },
        { file: 'src/renderer/src/store/useProfileStore.js', module: true },
        { file: 'electron.vite.config.js', module: true }
    ];
    for (const target of syntaxTargets) {
        const source = fs.readFileSync(path.join(REPO_ROOT, target.file), 'utf8');
        const result = spawnSync(process.execPath, target.module ? ['--input-type=module', '--check'] : ['--check'], {
            input: source,
            encoding: 'utf8',
            maxBuffer: 16 * 1024 * 1024
        });
        check(`syntax check ${target.file}`, result.status === 0, result.stderr || '');
    }
    for (const vueFile of ['src/renderer/src/components/Toolbar.vue', 'src/renderer/src/components/ProfileList.vue', 'src/renderer/src/components/ProfileCard.vue']) {
        const source = fs.readFileSync(path.join(REPO_ROOT, vueFile), 'utf8');
        const match = /<script setup>([\s\S]*?)<\/script>/.exec(source);
        check(`vue script block present ${vueFile}`, Boolean(match));
        const result = spawnSync(process.execPath, ['--input-type=module', '--check'], {
            input: match ? match[1] : '',
            encoding: 'utf8',
            maxBuffer: 16 * 1024 * 1024
        });
        check(`vue script syntax check ${vueFile}`, result.status === 0, result.stderr || '');
    }
}

async function main() {
    verifyGridAlgorithms();
    verifyCascadeAndCenterAlgorithms();
    verifyProfileDisplayNameSync();
    verifyCompliance();
    const beforeProcesses = readProcessSnapshot();
    const realState = { processes: [], server: null, tempRoot: '' };
    let realSummary = null;
    let realFailure = null;
    try {
        realSummary = await runRealKernelTest(realState);
    } catch (error) {
        realFailure = error;
    }
    const cleanupReport = await cleanupRealResources(realState);
    const afterProcesses = readProcessSnapshot();
    const processIsolation = verifyProcessIsolation(beforeProcesses, afterProcesses, cleanupReport);
    if (realFailure) {
        console.error(JSON.stringify({
            ok: false,
            passed,
            failedStage: 'real-kernel-win32',
            error: realFailure.message,
            cleanupReport,
            processIsolation
        }, null, 2));
        throw realFailure;
    }
    console.log(JSON.stringify({
        ok: true,
        passed,
        realKernelWin32: realSummary,
        cleanup: {
            isolated: true,
            tempRootRemoved: cleanupReport.tempRootRemoved,
            lingeringTestPids: cleanupReport.lingeringTestPids,
            processIsolation
        }
    }, null, 2));
}

main().catch(error => {
    console.error(error?.stack || String(error));
    process.exitCode = 1;
});
