const fs = require('fs');
const path = require('path');

// 内置内核的唯一真源：setup.js 用 DEFAULT_CHROME_BUILD_ID 下载 Chrome，
// 主进程再用同一个 build id 校验 UA 版本，避免「UA 说 147、内核是 150」这种可被
// 特征探测识别的错配。升级内核只需要改这一处，并重新执行 node setup.js。
const DEFAULT_CHROME_BUILD_ID = '150.0.7871.115';

const VERSION_PATTERN = /^\d+\.\d+\.\d+\.\d+$/;

const toVersionInfo = (buildId) => {
    if (typeof buildId !== 'string' || !VERSION_PATTERN.test(buildId.trim())) return null;
    const normalized = buildId.trim();
    const [major, minor, build, patch] = normalized.split('.').map((part) => Number(part));
    return {
        buildId: normalized,
        fullVersion: normalized,
        major,
        minor,
        build,
        patch
    };
};

const compareBuildId = (a, b) => {
    const left = a.split('.').map(Number);
    const right = b.split('.').map(Number);
    for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
        const diff = (left[index] || 0) - (right[index] || 0);
        if (diff !== 0) return diff;
    }
    return 0;
};

const candidateChromeRoots = () => {
    const roots = [];
    const push = (value) => {
        if (typeof value === 'string' && value.trim()) roots.push(value);
    };

    push(process.env.GEEKEZ_CHROME_ROOT);

    if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
        // 打包后 resources/puppeteer 由 electron-builder 的 extraResources 拷贝到此
        push(path.join(process.resourcesPath, 'puppeteer', 'chrome'));
    }

    // 开发态：out/main 与 src/main 都在仓库内，向上两级即项目根
    push(path.resolve(__dirname, '..', '..', 'resources', 'puppeteer', 'chrome'));

    // 注意：这里不要 require('electron')，在纯 node 环境（setup.js）下会触发二进制下载

    return Array.from(new Set(roots));
};

const listInstalledBuildIds = () => {
    const buildIds = [];
    for (const root of candidateChromeRoots()) {
        let entries = [];
        try {
            entries = fs.readdirSync(root, { withFileTypes: true });
        } catch (error) {
            continue;
        }
        for (const entry of entries) {
            if (!entry.isDirectory()) continue;
            // chrome-for-testing 的目录形如 150.0.7871.115，取第一段作为版本
            const matched = String(entry.name).match(/(\d+\.\d+\.\d+\.\d+)/);
            if (matched) buildIds.push(matched[1]);
        }
    }
    return buildIds;
};

let cachedKernelVersion;

const detectKernelVersion = () => {
    const buildIds = listInstalledBuildIds().sort(compareBuildId);
    if (buildIds.length > 0) {
        const detected = toVersionInfo(buildIds[buildIds.length - 1]);
        if (detected) return { ...detected, source: 'bundled' };
    }
    const fallback = toVersionInfo(DEFAULT_CHROME_BUILD_ID);
    return fallback ? { ...fallback, source: 'default' } : null;
};

/**
 * 读取内置 Chromium 的内核版本。
 * 结果在进程内缓存，返回 null 表示无法判定（此时调用方应保留原有行为）。
 */
const getKernelVersion = (options = {}) => {
    if (options.refresh === true) cachedKernelVersion = undefined;
    if (cachedKernelVersion === undefined) cachedKernelVersion = detectKernelVersion();
    return cachedKernelVersion;
};

exports.DEFAULT_CHROME_BUILD_ID = DEFAULT_CHROME_BUILD_ID;
exports.detectKernelVersion = detectKernelVersion;
exports.getKernelVersion = getKernelVersion;
