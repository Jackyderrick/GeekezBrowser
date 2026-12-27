const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs-extra');
const path = require('path');
const { spawn } = require('child_process');
const { Readable } = require('stream');
const chromiumLocator = require('./chromium-path');

const KERNEL_ENGINE_VALUES = ['auto', 'fingerprint-chromium', 'standard-chromium'];
const KERNEL_ENGINE_ENV_KEY = 'GEEKEZ_KERNEL_ENGINE';
const KERNEL_DIRS_ENV_KEY = 'GEEKEZ_KERNELS_DIR';
const BUNDLED_KERNELS_ENV_KEY = 'GEEKEZ_BUNDLED_KERNELS_DIR';
const EXECUTABLE_ENV_KEYS = ['GEEKEZ_CHROME_PATH', 'PUPPETEER_EXECUTABLE_PATH', 'CHROME_PATH', 'CHROMIUM_PATH'];
const KERNELS_DIR_NAME = '_kernels';
const BUNDLED_KERNELS_DIR_NAME = 'kernels';
const DOWNLOADS_DIR_NAME = '.downloads';
const STAGING_DIR_NAME = '.staging';
const KERNEL_META_FILE_NAME = 'kernel-meta.json';
const MANIFEST_PATH = '/api/kernels/manifest';
const MANIFEST_TIMEOUT_MS = 8000;
const DOWNLOAD_STALL_TIMEOUT_MS = 60000;
const PROGRESS_MIN_INTERVAL_MS = 150;
const PROGRESS_MIN_PERCENT_STEP = 1;
const MAX_EXECUTABLE_SCAN_DEPTH = 3;
const SEED_MODULUS = 2147483646;
const MAX_HARDWARE_CONCURRENCY = 32;
const MIN_HARDWARE_CONCURRENCY = 2;
const DEFAULT_GEOLOCATION_ACCURACY_METERS = 120;
const WINDOWS_EXECUTABLE_NAME = 'chrome.exe';
const POSIX_EXECUTABLE_NAME = 'chrome';
const KERNEL_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/i;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const DISCARDED_ARCHIVE_CODES = new Set([
    'KERNEL_HASH_MISMATCH',
    'KERNEL_RANGE_REJECTED',
    'KERNEL_ARCHIVE_UNSAFE',
    'KERNEL_EXECUTABLE_NOT_FOUND',
    'KERNEL_SIZE_OVERFLOW'
]);

const BUILT_IN_KERNEL_ENTRY = {
    id: 'fingerprint-chromium-148.0.7778.215-win32-x64',
    engine: 'fingerprint-chromium',
    version: '148.0.7778.215',
    major: 148,
    platform: 'win32',
    arch: 'x64',
    sha256: '9ef3f471b7a6641b4224532522b29141ce3746e27d55788d88e2fd951f362579',
    sizeBytes: 189767686,
    relativePath: 'ungoogled-chromium_148.0.7778.215-1.1_windows_x64/chrome.exe',
    fallbackUrls: [
        'https://github.com/adryfish/fingerprint-chromium/releases/download/148.0.7778.215/ungoogled-chromium_148.0.7778.215-1.1_windows_x64.zip'
    ]
};

const downloadInFlight = new Map();

const normalizeTextValue = (value) => (value === undefined || value === null ? '' : String(value).trim());

const normalizeKernelEngine = (value) => {
    const candidate = normalizeTextValue(value).toLowerCase();
    return KERNEL_ENGINE_VALUES.includes(candidate) ? candidate : 'auto';
};

const resolveKernelsDir = (dataPath, env = process.env) => {
    const overrideDir = normalizeTextValue(env && env[KERNEL_DIRS_ENV_KEY]);
    if (overrideDir) return path.resolve(overrideDir);
    return path.resolve(String(dataPath || ''), KERNELS_DIR_NAME);
};

const resolveBundledKernelsDir = (lookupContext = {}, env = process.env) => {
    const overrideDir = normalizeTextValue(env && env[BUNDLED_KERNELS_ENV_KEY]);
    if (overrideDir) return path.resolve(overrideDir);
    const context = lookupContext || {};
    if (context.isDev === true && normalizeTextValue(context.appPath)) {
        return path.resolve(context.appPath, 'resources', BUNDLED_KERNELS_DIR_NAME);
    }
    if (normalizeTextValue(context.resourcesPath)) {
        return path.resolve(context.resourcesPath, BUNDLED_KERNELS_DIR_NAME);
    }
    return '';
};

const parseVersionSegments = (version) => normalizeTextValue(version)
    .toLowerCase()
    .split(/[.+-]/)
    .map((segment) => (/^\d+$/.test(segment) ? Number(segment) : 0));

const compareKernelVersionDesc = (left, right) => {
    const leftSegments = parseVersionSegments(left && left.version);
    const rightSegments = parseVersionSegments(right && right.version);
    const segmentCount = Math.max(leftSegments.length, rightSegments.length);
    for (let index = 0; index < segmentCount; index += 1) {
        const leftValue = leftSegments[index] || 0;
        const rightValue = rightSegments[index] || 0;
        if (leftValue !== rightValue) return rightValue - leftValue;
    }
    return String((right && right.installedAt) || '').localeCompare(String((left && left.installedAt) || ''));
};

const listKernelsInDirectory = async (kernelsDir, source) => {
    const directory = normalizeTextValue(kernelsDir);
    if (!directory) return [];
    const entries = await fsp.readdir(directory, { withFileTypes: true }).catch(() => []);
    const kernels = [];
    for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (entry.name.startsWith('.')) continue;
        const meta = await readKernelMeta(path.join(directory, entry.name));
        if (!meta) continue;
        kernels.push({ ...meta, source });
    }
    kernels.sort(compareKernelVersionDesc);
    return kernels;
};

const resolvePlatformExecutableName = (platform) => (platform === 'win32' ? WINDOWS_EXECUTABLE_NAME : POSIX_EXECUTABLE_NAME);

const resolveEnvExecutableCandidate = (env) => {
    for (const envKey of EXECUTABLE_ENV_KEYS) {
        const candidate = normalizeTextValue(env && env[envKey]);
        if (candidate) return candidate;
    }
    return '';
};

const buildDownloadUrls = (entry, apiBaseUrl) => {
    const baseUrl = normalizeTextValue(apiBaseUrl).replace(/\/+$/, '');
    const urls = [];
    if (baseUrl) urls.push(`${baseUrl}/api/kernels/download/${encodeURIComponent(entry.id)}`);
    for (const fallbackUrl of Array.isArray(entry.fallbackUrls) ? entry.fallbackUrls : []) {
        const normalizedFallback = normalizeTextValue(fallbackUrl);
        if (normalizedFallback) urls.push(normalizedFallback);
    }
    return Array.from(new Set(urls));
};

const buildBuiltInManifest = (platform, arch, apiBaseUrl) => {
    const requestedPlatform = normalizeTextValue(platform).toLowerCase() || 'win32';
    const requestedArch = normalizeTextValue(arch).toLowerCase() || 'x64';
    const matches = BUILT_IN_KERNEL_ENTRY.platform === requestedPlatform && BUILT_IN_KERNEL_ENTRY.arch === requestedArch;
    const kernels = matches
        ? [{ ...BUILT_IN_KERNEL_ENTRY, urls: buildDownloadUrls(BUILT_IN_KERNEL_ENTRY, apiBaseUrl) }]
        : [];
    return {
        platform: requestedPlatform,
        arch: requestedArch,
        defaultKernelId: kernels.length > 0 ? kernels[0].id : null,
        kernels,
        source: 'builtin'
    };
};

const readJsonIfExists = async (filePath) => {
    try {
        return await fsp.readJson(filePath);
    } catch (error) {
        return null;
    }
};

const normalizeManifestEntry = (entry, apiBaseUrl) => {
    const id = normalizeTextValue(entry && entry.id);
    if (!id) return null;
    const fallbackUrls = (Array.isArray(entry.fallbackUrls) ? entry.fallbackUrls : [])
        .map((fallbackUrl) => normalizeTextValue(fallbackUrl))
        .filter(Boolean);
    const urls = Array.isArray(entry.urls) && entry.urls.length > 0
        ? entry.urls.map((url) => normalizeTextValue(url)).filter(Boolean)
        : buildDownloadUrls({ id, fallbackUrls }, apiBaseUrl);
    return {
        id,
        engine: normalizeTextValue(entry.engine) || 'fingerprint-chromium',
        version: normalizeTextValue(entry.version),
        major: Number.isInteger(entry.major) ? entry.major : Number(normalizeTextValue(entry.version).split('.')[0]) || null,
        platform: normalizeTextValue(entry.platform).toLowerCase(),
        arch: normalizeTextValue(entry.arch).toLowerCase(),
        sha256: normalizeTextValue(entry.sha256).toLowerCase(),
        sizeBytes: Number.isFinite(entry.sizeBytes) ? Number(entry.sizeBytes) : Number(entry.sizeBytes) || 0,
        relativePath: normalizeTextValue(entry.relativePath),
        fallbackUrls,
        urls
    };
};

const fetchKernelManifest = async (options = {}) => {
    const platform = normalizeTextValue(options.platform).toLowerCase() || process.platform;
    const arch = normalizeTextValue(options.arch).toLowerCase() || process.arch;
    const apiBaseUrl = normalizeTextValue(options.apiBaseUrl).replace(/\/+$/, '');
    const fetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : globalThis.fetch;
    const timeoutMs = Number.isFinite(options.timeoutMs) ? Number(options.timeoutMs) : MANIFEST_TIMEOUT_MS;

    if (!apiBaseUrl || typeof fetchImpl !== 'function') {
        return buildBuiltInManifest(platform, arch, apiBaseUrl);
    }

    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const requestUrl = `${apiBaseUrl}${MANIFEST_PATH}?platform=${encodeURIComponent(platform)}&arch=${encodeURIComponent(arch)}`;
        const response = await fetchImpl(requestUrl, { signal: controller.signal, headers: { Accept: 'application/json' } });
        if (!response || response.ok !== true) throw new Error(`manifest request failed with status ${response ? response.status : 'unknown'}`);
        const payload = await response.json();
        const data = payload && payload.data ? payload.data : null;
        const kernels = (Array.isArray(data && data.kernels) ? data.kernels : [])
            .map((entry) => normalizeManifestEntry(entry, apiBaseUrl))
            .filter(Boolean);
        if (!data || kernels.length === 0) throw new Error('manifest returned no kernels');
        return {
            platform: normalizeTextValue(data.platform).toLowerCase() || platform,
            arch: normalizeTextValue(data.arch).toLowerCase() || arch,
            defaultKernelId: normalizeTextValue(data.defaultKernelId) || kernels[0].id,
            kernels,
            source: 'remote'
        };
    } catch (error) {
        return buildBuiltInManifest(platform, arch, apiBaseUrl);
    } finally {
        clearTimeout(timeoutHandle);
    }
};

const hasUnsafeRelativePath = (rawPath) => {
    const text = String(rawPath || '');
    if (!text || text.includes('\0')) return true;
    const normalized = text.replace(/\\/g, '/');
    if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return true;
    const segments = normalized.split('/');
    return segments.includes('..');
};

const isWithinDirectory = (rootDir, candidatePath, allowEqual = false) => {
    const normalizedRoot = path.resolve(rootDir);
    const normalizedCandidate = path.resolve(candidatePath);
    const relative = path.relative(normalizedRoot, normalizedCandidate);
    if (!relative) return allowEqual;
    if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return false;
    return true;
};

const readKernelMeta = async (kernelDir) => {
    const meta = await readJsonIfExists(path.join(kernelDir, KERNEL_META_FILE_NAME));
    if (!meta || typeof meta !== 'object') return null;
    const executableRelativePath = normalizeTextValue(meta.executableRelativePath);
    if (hasUnsafeRelativePath(executableRelativePath)) return null;
    const kernelRoot = path.resolve(kernelDir);
    const executablePath = path.resolve(kernelRoot, executableRelativePath);
    if (!isWithinDirectory(kernelRoot, executablePath, false)) return null;
    try {
        const [rootRealPath, executableRealPath] = await Promise.all([fsp.realpath(kernelRoot), fsp.realpath(executablePath)]);
        if (!isWithinDirectory(rootRealPath, executableRealPath, false)) return null;
        const executableStat = await fsp.stat(executableRealPath);
        if (!executableStat.isFile()) return null;
    } catch (error) {
        return null;
    }
    return {
        id: normalizeTextValue(meta.id),
        engine: normalizeTextValue(meta.engine) || 'fingerprint-chromium',
        version: normalizeTextValue(meta.version),
        major: Number.isInteger(meta.major) ? meta.major : null,
        platform: normalizeTextValue(meta.platform).toLowerCase(),
        arch: normalizeTextValue(meta.arch).toLowerCase(),
        sha256: normalizeTextValue(meta.sha256).toLowerCase(),
        installedAt: normalizeTextValue(meta.installedAt),
        kernelDir,
        executableRelativePath,
        executablePath
    };
};

const listInstalledKernels = async (dataPath, env = process.env) => {
    const kernelsDir = resolveKernelsDir(dataPath, env);
    return listKernelsInDirectory(kernelsDir, 'managed');
};

const listBundledKernels = async (lookupContext = {}, env = process.env) => {
    const bundledKernelsDir = resolveBundledKernelsDir(lookupContext, env);
    return listKernelsInDirectory(bundledKernelsDir, 'bundled');
};

const resolveEngineForExecutable = async (executablePath, env) => {
    const envEngine = normalizeTextValue(env && env[KERNEL_ENGINE_ENV_KEY]).toLowerCase();
    if (envEngine === 'fingerprint-chromium' || envEngine === 'standard-chromium') return envEngine;
    const meta = await readKernelMeta(path.dirname(executablePath));
    if (meta && (meta.engine === 'fingerprint-chromium' || meta.engine === 'standard-chromium')) return meta.engine;
    const normalizedPath = executablePath.toLowerCase().replace(/\\/g, '/');
    return normalizedPath.includes('fingerprint-chromium') ? 'fingerprint-chromium' : 'standard-chromium';
};

const resolveInstalledKernel = async (options = {}) => {
    const dataPath = String(options.dataPath || '');
    const env = options.env || process.env;
    const kernelEngine = normalizeKernelEngine(options.kernelEngine);
    const lookupContext = options.lookupContext || {};
    const platform = normalizeTextValue(lookupContext.platform) || process.platform;

    const envExecutable = resolveEnvExecutableCandidate(env);
    if (envExecutable && chromiumLocator.canLaunch(envExecutable, platform)) {
        const engine = await resolveEngineForExecutable(envExecutable, env);
        return {
            engine,
            kernelId: null,
            version: '',
            major: null,
            executablePath: envExecutable,
            source: 'environment'
        };
    }

    if (kernelEngine !== 'standard-chromium') {
        const installed = await listInstalledKernels(dataPath, env);
        for (const kernel of installed) {
            if (kernel.engine !== 'fingerprint-chromium') continue;
            if (kernel.platform && kernel.platform !== platform) continue;
            if (chromiumLocator.canLaunch(kernel.executablePath, platform) !== true) continue;
            return {
                engine: 'fingerprint-chromium',
                kernelId: kernel.id,
                version: kernel.version,
                major: kernel.major,
                executablePath: kernel.executablePath,
                source: 'managed'
            };
        }
    }

    if (kernelEngine !== 'standard-chromium') {
        const bundled = await listBundledKernels(lookupContext, env);
        for (const kernel of bundled) {
            if (kernel.engine !== 'fingerprint-chromium') continue;
            if (kernel.platform && kernel.platform !== platform) continue;
            if (chromiumLocator.canLaunch(kernel.executablePath, platform) !== true) continue;
            return {
                engine: 'fingerprint-chromium',
                kernelId: kernel.id,
                version: kernel.version,
                major: kernel.major,
                executablePath: kernel.executablePath,
                source: 'bundled'
            };
        }
    }

    if (kernelEngine !== 'fingerprint-chromium') {
        const details = chromiumLocator.getChromiumPathDetails(lookupContext);
        if (details && details.executablePath) {
            return {
                engine: 'standard-chromium',
                kernelId: null,
                version: '',
                major: null,
                executablePath: details.executablePath,
                source: details.source ? `standard:${details.source}` : 'standard'
            };
        }
    }

    return null;
};

const resolveFingerprintSeed = (profile) => {
    const rawSeed = Number(profile && profile.fingerprint ? profile.fingerprint.noiseSeed : undefined);
    if (Number.isFinite(rawSeed) && Math.floor(Math.abs(rawSeed)) >= 1) {
        return ((Math.floor(Math.abs(rawSeed)) - 1) % SEED_MODULUS) + 1;
    }
    const digest = crypto.createHash('sha256').update(String((profile && profile.id) || 'geekez-default')).digest();
    return (digest.readUInt32BE(0) % SEED_MODULUS) + 1;
};

const resolvePlatformToken = (profile, hostPlatform) => {
    const rawPlatform = normalizeTextValue(profile && profile.fingerprint ? profile.fingerprint.platform : '').toLowerCase();
    if (rawPlatform.includes('win')) return 'windows';
    if (rawPlatform.includes('mac') || rawPlatform.includes('darwin')) return 'macos';
    if (rawPlatform.includes('linux')) return 'linux';
    if (hostPlatform === 'darwin') return 'macos';
    if (hostPlatform === 'linux') return 'linux';
    return 'windows';
};

const resolveTimezoneArgument = (profile, runtimeContext) => {
    const runtimeTimezone = normalizeTextValue(runtimeContext && runtimeContext.timezone);
    if (runtimeTimezone && runtimeTimezone.toLowerCase() !== 'auto' && runtimeTimezone.toLowerCase() !== 'none') {
        return runtimeTimezone;
    }
    const profileTimezone = normalizeTextValue(profile && profile.fingerprint ? profile.fingerprint.timezone : '');
    if (!profileTimezone) return '';
    const lowered = profileTimezone.toLowerCase();
    if (lowered === 'auto' || lowered === 'none') return '';
    return profileTimezone;
};

const resolveKernelMetaFileVersion = (executablePath) => {
    let currentDir = path.dirname(executablePath);
    for (let depth = 0; depth < MAX_EXECUTABLE_SCAN_DEPTH; depth += 1) {
        try {
            const meta = JSON.parse(fs.readFileSync(path.join(currentDir, KERNEL_META_FILE_NAME), 'utf8'));
            const version = normalizeTextValue(meta && meta.version);
            if (version) return version;
        } catch (error) {
        }
        const parentDir = path.dirname(currentDir);
        if (parentDir === currentDir) break;
        currentDir = parentDir;
    }
    return '';
};

const resolveFingerprintBrandVersion = (runtimeContext = {}) => {
    const directVersion = normalizeTextValue(
        runtimeContext.kernelVersion ||
        runtimeContext.version ||
        (runtimeContext.kernelMeta && runtimeContext.kernelMeta.version)
    );
    if (directVersion) return directVersion;
    const executablePath = normalizeTextValue(runtimeContext.executablePath);
    if (executablePath) {
        const metaVersion = resolveKernelMetaFileVersion(executablePath);
        if (metaVersion) return metaVersion;
    }
    return BUILT_IN_KERNEL_ENTRY.version;
};

const buildFingerprintChromiumArgs = (profile, runtimeContext = {}) => {
    const seed = resolveFingerprintSeed(profile);
    const platformToken = resolvePlatformToken(profile, runtimeContext.hostPlatform || process.platform);
    const brandVersion = resolveFingerprintBrandVersion(runtimeContext);
    const args = [
        `--fingerprint=${seed}`,
        '--disable-spoofing=canvas,gpu',
        '--fingerprint-brand=Chrome',
        `--fingerprint-brand-version=${brandVersion}`,
        `--fingerprint-platform=${platformToken}`
    ];
    const hardwareConcurrency = Number(profile && profile.fingerprint ? profile.fingerprint.hardwareConcurrency : NaN);
    if (Number.isInteger(hardwareConcurrency) &&
        hardwareConcurrency >= MIN_HARDWARE_CONCURRENCY &&
        hardwareConcurrency <= MAX_HARDWARE_CONCURRENCY) {
        args.push(`--fingerprint-hardware-concurrency=${hardwareConcurrency}`);
    }
    const timezoneArgument = resolveTimezoneArgument(profile, runtimeContext);
    if (timezoneArgument) args.push(`--timezone=${timezoneArgument}`);
    return args;
};

const parseGeolocationCoordinate = (value, minimum, maximum) => {
    const isNumeric = typeof value === 'number' || typeof value === 'string';
    if (!isNumeric) return null;
    if (typeof value === 'string' && value.trim().length === 0) return null;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return null;
    if (parsed < minimum || parsed > maximum) return null;
    return parsed;
};

const resolveGeolocationPayload = (fingerprint) => {
    const geolocation = fingerprint ? fingerprint.geolocation : null;
    if (!geolocation || typeof geolocation !== 'object' || Array.isArray(geolocation)) return null;
    const latitude = parseGeolocationCoordinate(geolocation.latitude, -90, 90);
    const longitude = parseGeolocationCoordinate(geolocation.longitude, -180, 180);
    if (latitude === null || longitude === null) return null;
    const rawAccuracy = Number(geolocation.accuracy);
    const accuracy = Number.isFinite(rawAccuracy) && rawAccuracy > 0 ? rawAccuracy : DEFAULT_GEOLOCATION_ACCURACY_METERS;
    return { latitude, longitude, accuracy };
};

const hashFileSha256 = (filePath) => new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', (error) => reject(error));
});

const createProgressEmitter = (onProgress) => {
    const state = { lastEmittedAt: 0, lastPercent: -1, lastPhase: '' };
    return (payload) => {
        if (typeof onProgress !== 'function') return;
        const now = Date.now();
        const percent = Number.isFinite(payload.percent) ? payload.percent : 0;
        const phaseChanged = payload.phase !== state.lastPhase;
        const intervalElapsed = now - state.lastEmittedAt >= PROGRESS_MIN_INTERVAL_MS;
        const percentMoved = Math.abs(percent - state.lastPercent) >= PROGRESS_MIN_PERCENT_STEP;
        if (!phaseChanged && !intervalElapsed && !percentMoved) return;
        state.lastEmittedAt = now;
        state.lastPercent = percent;
        state.lastPhase = payload.phase;
        try {
            onProgress(payload);
        } catch (error) {
        }
    };
};

const removeFileIfExists = async (filePath) => {
    await fsp.remove(filePath).catch(() => { });
};

const downloadArchiveFromUrl = async (options) => {
    const { url, partPath, expectedSize, fetchImpl, emit, kernelId } = options;
    const existingStat = await fsp.stat(partPath).catch(() => null);
    const existingSize = existingStat && existingStat.isFile() ? existingStat.size : 0;
    const canResume = existingSize > 0 && existingSize < expectedSize;
    const requestHeaders = canResume ? { Range: `bytes=${existingSize}-` } : {};

    const controller = new AbortController();
    let stallTimer = setTimeout(() => controller.abort(), DOWNLOAD_STALL_TIMEOUT_MS);
    const resetStallTimer = () => {
        clearTimeout(stallTimer);
        stallTimer = setTimeout(() => controller.abort(), DOWNLOAD_STALL_TIMEOUT_MS);
    };

    let writeStream = null;
    try {
        const response = await fetchImpl(url, {
            headers: requestHeaders,
            redirect: 'follow',
            signal: controller.signal
        });
        if (response.status === 416) {
            const rangeError = new Error('server rejected resume range');
            rangeError.code = 'KERNEL_RANGE_REJECTED';
            throw rangeError;
        }
        if (response.status !== 200 && response.status !== 206) {
            const statusError = new Error(`download failed with status ${response.status}`);
            statusError.code = 'KERNEL_DOWNLOAD_HTTP_ERROR';
            throw statusError;
        }
        const appendMode = response.status === 206 && canResume;
        if (!appendMode) await removeFileIfExists(partPath);

        writeStream = fs.createWriteStream(partPath, { flags: appendMode ? 'a' : 'w' });
        const startOffset = appendMode ? existingSize : 0;
        const totalBytes = expectedSize > 0
            ? expectedSize
            : Number(response.headers.get('content-length') || 0) + startOffset;
        const startedAt = Date.now();
        let downloadedBytes = startOffset;

        emit({
            phase: 'downloading',
            percent: totalBytes > 0 ? Math.min(99, Math.floor((downloadedBytes / totalBytes) * 100)) : 0,
            downloadedBytes,
            totalBytes,
            speedBytesPerSec: 0,
            sourceUrl: url,
            message: `downloading ${kernelId}`
        });

        const bodyStream = Readable.fromWeb(response.body);
        for await (const chunk of bodyStream) {
            resetStallTimer();
            if (!writeStream.write(chunk)) {
                await new Promise((resolve) => writeStream.once('drain', resolve));
            }
            downloadedBytes += chunk.length;
            const elapsedSeconds = Math.max((Date.now() - startedAt) / 1000, 0.001);
            emit({
                phase: 'downloading',
                percent: totalBytes > 0 ? Math.min(99, Math.floor((downloadedBytes / totalBytes) * 100)) : 0,
                downloadedBytes,
                totalBytes,
                speedBytesPerSec: Math.round((downloadedBytes - startOffset) / elapsedSeconds),
                sourceUrl: url,
                message: `downloading ${kernelId}`
            });
        }
        await new Promise((resolve, reject) => {
            writeStream.end((error) => (error ? reject(error) : resolve()));
        });
        writeStream = null;

        const finalStat = await fsp.stat(partPath);
        if (totalBytes > 0 && finalStat.size !== totalBytes) {
            const overflowed = finalStat.size > totalBytes;
            const sizeError = new Error(`archive size mismatch expected=${totalBytes} actual=${finalStat.size}`);
            sizeError.code = overflowed ? 'KERNEL_SIZE_OVERFLOW' : 'KERNEL_SIZE_MISMATCH';
            throw sizeError;
        }
        return { downloadedBytes: finalStat.size, totalBytes };
    } finally {
        clearTimeout(stallTimer);
        if (writeStream) {
            writeStream.destroy();
        }
    }
};

const runExternalCommand = (command, args, options = {}) => new Promise((resolve) => {
    let child;
    try {
        child = spawn(command, args, { windowsHide: true, stdio: 'ignore', cwd: options.cwd });
    } catch (error) {
        resolve(false);
        return;
    }
    child.on('error', () => resolve(false));
    child.on('close', (exitCode) => resolve(exitCode === 0));
});

const resolveArchiveEntryTarget = (stagingRoot, entryName) => {
    const name = String(entryName || '');
    if (hasUnsafeRelativePath(name)) {
        const unsafeError = new Error('archive entry is unsafe');
        unsafeError.code = 'KERNEL_ARCHIVE_UNSAFE';
        throw unsafeError;
    }
    const resolvedRoot = path.resolve(stagingRoot);
    const entryTarget = path.resolve(resolvedRoot, name);
    if (!isWithinDirectory(resolvedRoot, entryTarget, true)) {
        const zipSlipError = new Error('archive entry escapes staging directory');
        zipSlipError.code = 'KERNEL_ARCHIVE_UNSAFE';
        throw zipSlipError;
    }
    return entryTarget;
};

const validateArchiveEntries = (archivePath, stagingDir) => {
    const AdmZip = require('adm-zip');
    const zip = new AdmZip(archivePath);
    const stagingRoot = path.resolve(stagingDir);
    for (const entry of zip.getEntries()) {
        resolveArchiveEntryTarget(stagingRoot, entry.entryName);
        const mode = (Number(entry.header && entry.header.attr) >>> 16) & 0xffff;
        const fileType = mode & 0xf000;
        if (fileType !== 0 && fileType !== 0x8000 && fileType !== 0x4000) {
            const unsafeError = new Error('archive contains a link entry');
            unsafeError.code = 'KERNEL_ARCHIVE_UNSAFE';
            throw unsafeError;
        }
    }
    return zip;
};

const validateExtractedTree = async (rootDir) => {
    for (const entry of await fsp.readdir(rootDir, { withFileTypes: true })) {
        const itemPath = path.join(rootDir, entry.name);
        const stat = await fsp.lstat(itemPath);
        if (stat.isSymbolicLink()) {
            const unsafeError = new Error('archive extraction created a symbolic link');
            unsafeError.code = 'KERNEL_ARCHIVE_UNSAFE';
            throw unsafeError;
        }
        if (stat.isDirectory()) await validateExtractedTree(itemPath);
    }
};

const extractArchiveWithAdmZip = (archivePath, stagingDir) => {
    const zip = validateArchiveEntries(archivePath, stagingDir);
    zip.extractAllTo(path.resolve(stagingDir), true);
};

const extractKernelArchive = async (archivePath, stagingDir) => {
    await fsp.ensureDir(stagingDir);
    validateArchiveEntries(archivePath, stagingDir);
    if (process.platform === 'win32') {
        const relativeArchivePath = path.relative(stagingDir, archivePath);
        if (relativeArchivePath && !path.isAbsolute(relativeArchivePath)) {
            const tarSucceeded = await runExternalCommand('tar.exe', ['-xf', relativeArchivePath], { cwd: stagingDir });
            if (tarSucceeded) {
                await validateExtractedTree(stagingDir);
                return;
            }
            await fsp.emptyDir(stagingDir);
        }
    } else {
        const unzipSucceeded = await runExternalCommand('unzip', ['-q', '-o', archivePath, '-d', stagingDir]);
        if (unzipSucceeded) {
            await validateExtractedTree(stagingDir);
            return;
        }
        await fsp.emptyDir(stagingDir);
    }
    extractArchiveWithAdmZip(archivePath, stagingDir);
    await validateExtractedTree(stagingDir);
};

const findKernelExecutable = async (rootDir, platform) => {
    const executableName = resolvePlatformExecutableName(platform);
    let currentLevel = [path.resolve(rootDir)];
    for (let depth = 0; depth <= MAX_EXECUTABLE_SCAN_DEPTH; depth += 1) {
        const nextLevel = [];
        for (const directory of currentLevel) {
            const entries = await fsp.readdir(directory, { withFileTypes: true }).catch(() => []);
            for (const entry of entries) {
                const entryPath = path.join(directory, entry.name);
                if (entry.isFile() && entry.name.toLowerCase() === executableName) {
                    if (chromiumLocator.canLaunch(entryPath, platform)) return entryPath;
                } else if (entry.isDirectory()) {
                    nextLevel.push(entryPath);
                }
            }
        }
        currentLevel = nextLevel;
        if (currentLevel.length === 0) break;
    }
    return null;
};

const installKernelArchive = async (options) => {
    const { kernel, partPath, kernelsDir, platform, emit } = options;
    const stagingRoot = path.join(kernelsDir, STAGING_DIR_NAME);
    const stagingDir = path.join(stagingRoot, `${kernel.id}-${Date.now()}`);
    const targetDir = path.join(kernelsDir, kernel.id);

    try {
        emit({
            phase: 'extracting',
            percent: 100,
            downloadedBytes: kernel.sizeBytes,
            totalBytes: kernel.sizeBytes,
            speedBytesPerSec: 0,
            sourceUrl: '',
            message: `extracting ${kernel.id}`
        });
        await extractKernelArchive(partPath, stagingDir);
        const executablePath = await findKernelExecutable(stagingDir, platform);
        if (!executablePath) {
            const missingError = new Error('archive does not contain a launchable browser executable');
            missingError.code = 'KERNEL_EXECUTABLE_NOT_FOUND';
            throw missingError;
        }
        const executableRelativePath = path.relative(stagingDir, executablePath).split(path.sep).join('/');
        const meta = {
            id: kernel.id,
            engine: kernel.engine,
            version: kernel.version,
            major: kernel.major,
            platform: kernel.platform,
            arch: kernel.arch,
            sha256: kernel.sha256,
            executableRelativePath,
            installedAt: new Date().toISOString()
        };
        await fsp.writeJson(path.join(stagingDir, KERNEL_META_FILE_NAME), meta);
        await fsp.remove(targetDir);
        await fsp.ensureDir(kernelsDir);
        await fsp.move(stagingDir, targetDir, { overwrite: true });
        await removeFileIfExists(partPath);
        emit({
            phase: 'ready',
            percent: 100,
            downloadedBytes: kernel.sizeBytes,
            totalBytes: kernel.sizeBytes,
            speedBytesPerSec: 0,
            sourceUrl: '',
            message: `installed ${kernel.id}`
        });
        return {
            kernelId: kernel.id,
            engine: kernel.engine,
            version: kernel.version,
            major: kernel.major,
            executablePath: path.join(targetDir, executableRelativePath),
            kernelDir: targetDir
        };
    } finally {
        await fsp.remove(stagingDir).catch(() => { });
        await fsp.rmdir(stagingRoot).catch(() => { });
    }
};

const runKernelInstall = async (options) => {
    const dataPath = String(options.dataPath || '');
    const env = options.env || process.env;
    const platform = normalizeTextValue(options.platform).toLowerCase() || process.platform;
    const arch = normalizeTextValue(options.arch).toLowerCase() || process.arch;
    const kernelId = normalizeTextValue(options.kernelId) || BUILT_IN_KERNEL_ENTRY.id;
    const apiBaseUrl = normalizeTextValue(options.apiBaseUrl).replace(/\/+$/, '');
    const fetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : globalThis.fetch;
    const emit = createProgressEmitter(options.onProgress);

    const kernelsDir = resolveKernelsDir(dataPath, env);
    const downloadsDir = path.join(kernelsDir, DOWNLOADS_DIR_NAME);
    await fsp.ensureDir(downloadsDir);

    const manifest = await fetchKernelManifest({ apiBaseUrl, platform, arch, fetchImpl });
    const kernel = manifest.kernels.find((entry) => entry.id === kernelId)
        || normalizeManifestEntry({ ...BUILT_IN_KERNEL_ENTRY, urls: buildDownloadUrls(BUILT_IN_KERNEL_ENTRY, apiBaseUrl) }, apiBaseUrl);
    const downloadUrls = Array.isArray(kernel.urls) && kernel.urls.length > 0
        ? kernel.urls
        : buildDownloadUrls(kernel, apiBaseUrl);
    const partPath = path.join(downloadsDir, `${kernel.id}.zip.part`);
    const expectedSize = Number(kernel.sizeBytes) > 0 ? Number(kernel.sizeBytes) : 0;
    const expectedSha256 = String(kernel.sha256 || '').trim().toLowerCase();
    const failures = [];

    if (!SHA256_PATTERN.test(expectedSha256)) {
        const missingHashError = new Error(`kernel manifest has no valid sha256 for ${kernel.id}`);
        missingHashError.code = 'KERNEL_HASH_MISSING';
        throw missingHashError;
    }
    const emitKernelProgress = (payload) => emit({ ...payload, kernelId: kernel.id });

    for (const sourceUrl of downloadUrls) {
        try {
            await downloadArchiveFromUrl({
                url: sourceUrl,
                partPath,
                expectedSize,
                fetchImpl,
                emit: emitKernelProgress,
                kernelId: kernel.id
            });
            emitKernelProgress({
                phase: 'verifying',
                percent: 100,
                downloadedBytes: expectedSize,
                totalBytes: expectedSize,
                speedBytesPerSec: 0,
                sourceUrl,
                message: `verifying ${kernel.id}`
            });
            const actualSha256 = await hashFileSha256(partPath);
            if (actualSha256 !== expectedSha256) {
                await removeFileIfExists(partPath);
                const hashError = new Error(`hash mismatch expected=${expectedSha256} actual=${actualSha256}`);
                hashError.code = 'KERNEL_HASH_MISMATCH';
                throw hashError;
            }
            return await installKernelArchive({ kernel, partPath, kernelsDir, platform, emit: emitKernelProgress });
        } catch (error) {
            const message = error && error.message ? error.message : 'download failed';
            failures.push(`${sourceUrl}=${message}`);
            if (error && DISCARDED_ARCHIVE_CODES.has(error.code)) {
                await removeFileIfExists(partPath);
            }
            if (error && error.code === 'KERNEL_RANGE_REJECTED') {
                try {
                    await downloadArchiveFromUrl({
                        url: sourceUrl,
                        partPath,
                        expectedSize,
                        fetchImpl,
                        emit: emitKernelProgress,
                        kernelId: kernel.id
                    });
                    const retrySha256 = await hashFileSha256(partPath);
                    if (retrySha256 !== expectedSha256) {
                        await removeFileIfExists(partPath);
                        failures.push(`${sourceUrl}=retry hash mismatch`);
                    } else {
                        return await installKernelArchive({ kernel, partPath, kernelsDir, platform, emit: emitKernelProgress });
                    }
                } catch (retryError) {
                    failures.push(`${sourceUrl}=retry ${retryError && retryError.message ? retryError.message : 'failed'}`);
                    if (retryError && DISCARDED_ARCHIVE_CODES.has(retryError.code)) {
                        await removeFileIfExists(partPath);
                    }
                }
            }
        }
    }

    emitKernelProgress({
        phase: 'error',
        percent: 0,
        downloadedBytes: 0,
        totalBytes: expectedSize,
        speedBytesPerSec: 0,
        sourceUrl: '',
        message: `kernel download failed ${kernel.id}`
    });
    const downloadError = new Error(failures.join('; ') || 'kernel download failed');
    downloadError.code = 'KERNEL_DOWNLOAD_FAILED';
    throw downloadError;
};

const downloadAndInstallKernel = async (options = {}) => {
    const dataPath = String(options.dataPath || '');
    const kernelId = normalizeTextValue(options.kernelId) || BUILT_IN_KERNEL_ENTRY.id;
    const inflightKey = `${path.resolve(dataPath)}:${kernelId}`;
    const requestedListener = typeof options.onProgress === 'function' ? options.onProgress : null;
    const inFlight = downloadInFlight.get(inflightKey);
    if (inFlight) {
        if (requestedListener) inFlight.listeners.add(requestedListener);
        return inFlight.promise;
    }
    const listeners = new Set();
    if (requestedListener) listeners.add(requestedListener);
    const broadcast = (payload) => {
        for (const listener of listeners) {
            try {
                listener(payload);
            } catch (error) {
            }
        }
    };
    const task = runKernelInstall({ ...options, kernelId, onProgress: broadcast }).finally(() => {
        downloadInFlight.delete(inflightKey);
        listeners.clear();
    });
    downloadInFlight.set(inflightKey, { promise: task, listeners });
    return task;
};

const isKernelDownloading = (kernelId) => {
    const normalizedKernelId = normalizeTextValue(kernelId);
    if (!normalizedKernelId) return false;
    for (const inflightKey of downloadInFlight.keys()) {
        if (inflightKey.endsWith(`:${normalizedKernelId}`)) return true;
    }
    return false;
};

const readKernelStatus = async (options = {}) => {
    const dataPath = String(options.dataPath || '');
    const env = options.env || process.env;
    const lookupContext = options.lookupContext || {};
    const kernelEngine = normalizeKernelEngine(options.kernelEngine);
    const platform = normalizeTextValue(lookupContext.platform) || process.platform;
    const arch = normalizeTextValue(options.arch) || process.arch;
    const installed = await listInstalledKernels(dataPath, env);
    const bundled = await listBundledKernels(lookupContext, env);
    const active = await resolveInstalledKernel({ dataPath, kernelEngine, lookupContext, env });
    return {
        engineMode: kernelEngine,
        platform,
        arch,
        kernelsDir: resolveKernelsDir(dataPath, env),
        bundledKernelsDir: resolveBundledKernelsDir(lookupContext, env),
        manageable: platform === 'win32' && arch === 'x64',
        activeKernel: active
            ? {
                engine: active.engine,
                kernelId: active.kernelId,
                version: active.version,
                major: active.major,
                executablePath: active.executablePath,
                source: active.source
            }
            : null,
        managedKernels: installed.map((kernel) => ({
            id: kernel.id,
            engine: kernel.engine,
            version: kernel.version,
            major: kernel.major,
            platform: kernel.platform,
            arch: kernel.arch,
            installedAt: kernel.installedAt,
            executablePath: kernel.executablePath,
            source: 'managed'
        })),
        bundledKernels: bundled.map((kernel) => ({
            id: kernel.id,
            engine: kernel.engine,
            version: kernel.version,
            major: kernel.major,
            platform: kernel.platform,
            arch: kernel.arch,
            installedAt: kernel.installedAt,
            executablePath: kernel.executablePath,
            source: 'bundled'
        })),
        catalog: [{
            id: BUILT_IN_KERNEL_ENTRY.id,
            engine: BUILT_IN_KERNEL_ENTRY.engine,
            version: BUILT_IN_KERNEL_ENTRY.version,
            major: BUILT_IN_KERNEL_ENTRY.major,
            platform: BUILT_IN_KERNEL_ENTRY.platform,
            arch: BUILT_IN_KERNEL_ENTRY.arch,
            sizeBytes: BUILT_IN_KERNEL_ENTRY.sizeBytes
        }]
    };
};

const resolveManagedKernelDir = (kernelsDir, kernelId) => {
    if (!KERNEL_ID_PATTERN.test(kernelId) || kernelId.includes('..')) {
        const unsafeError = new Error('kernel path escapes kernels directory');
        unsafeError.code = 'KERNEL_PATH_UNSAFE';
        throw unsafeError;
    }
    const kernelsRoot = path.resolve(kernelsDir);
    const targetDir = path.resolve(kernelsRoot, kernelId);
    if (targetDir === kernelsRoot || !targetDir.startsWith(kernelsRoot + path.sep)) {
        const unsafeError = new Error('kernel path escapes kernels directory');
        unsafeError.code = 'KERNEL_PATH_UNSAFE';
        throw unsafeError;
    }
    return targetDir;
};

const removeManagedKernel = async (options = {}) => {
    const dataPath = String(options.dataPath || '');
    const env = options.env || process.env;
    const kernelId = normalizeTextValue(options.kernelId);
    if (!kernelId) {
        const invalidError = new Error('kernelId is required');
        invalidError.code = 'KERNEL_ID_REQUIRED';
        throw invalidError;
    }
    const kernelsDir = resolveKernelsDir(dataPath, env);
    const targetDir = resolveManagedKernelDir(kernelsDir, kernelId);
    await fsp.remove(targetDir);
    return { removedKernelId: kernelId };
};

module.exports = {
    BUILT_IN_KERNEL_ENTRY,
    normalizeKernelEngine,
    resolveKernelsDir,
    resolveBundledKernelsDir,
    fetchKernelManifest,
    listInstalledKernels,
    listBundledKernels,
    resolveInstalledKernel,
    buildFingerprintChromiumArgs,
    resolveArchiveEntryTarget,
    readKernelMeta,
    extractKernelArchive,
    resolveGeolocationPayload,
    downloadAndInstallKernel,
    isKernelDownloading,
    readKernelStatus,
    removeManagedKernel
};
