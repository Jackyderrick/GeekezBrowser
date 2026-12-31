const crypto = require('crypto');
const path = require('path');
const fs = require('fs-extra');

const FINGERPRINT_BASELINES_FILE_NAME = 'fingerprint-baselines.json';
const MAXIMUM_BASELINE_RECORDS = 200;
const BASELINE_FILE_VERSION = 1;
const MAXIMUM_NAME_LENGTH = 120;
const MAXIMUM_BUILD_ID_LENGTH = 64;
const MAXIMUM_GRADE_LENGTH = 16;
const MAXIMUM_NOTES_LENGTH = 500;
const MAXIMUM_PLATFORM_LENGTH = 16;
const MAXIMUM_LIES_COUNT = 999;

const FINGERPRINT_CHECK_SITES = [
    { id: 'pixelscan', name: 'Pixelscan', url: 'https://pixelscan.net/fingerprint-check' },
    { id: 'browserscan', name: 'BrowserScan', url: 'https://www.browserscan.net/' },
    { id: 'creepjs', name: 'CreepJS', url: 'https://abrahamjuliot.github.io/creepjs/' }
];

const PIXELSCAN_STATUS_VALUES = ['pass', 'warn', 'fail', 'untested'];
const PROXY_MODE_VALUES = ['proxy', 'direct', 'unset'];

function normalizeText(value, maxLength) {
    if (value === null || value === undefined) return '';
    return String(value).trim().slice(0, maxLength);
}

function normalizeIdentifier(value) {
    const text = normalizeText(value, MAXIMUM_BUILD_ID_LENGTH);
    return text || crypto.randomUUID();
}

function normalizeIsoTimestamp(value) {
    const text = typeof value === 'string' ? value.trim() : '';
    if (text) {
        const parsed = new Date(text);
        if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
    }
    return new Date().toISOString();
}

function normalizePositiveInteger(value) {
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue) || numericValue <= 0) return null;
    return Math.floor(numericValue);
}

function normalizeBrowserscanScore(value) {
    if (value === null || value === undefined || value === '') return null;
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) return null;
    const clamped = Math.min(100, Math.max(0, numericValue));
    return Math.round(clamped * 10) / 10;
}

function normalizeCreepjsLies(value) {
    if (value === null || value === undefined || value === '') return null;
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue) || numericValue < 0) return null;
    return Math.floor(Math.min(MAXIMUM_LIES_COUNT, numericValue));
}

function normalizeEnumValue(value, allowedValues, fallbackValue) {
    const normalized = String(value ?? '').trim().toLowerCase();
    return allowedValues.includes(normalized) ? normalized : fallbackValue;
}

function normalizeBaselineRecord(input, defaults) {
    const source = input && typeof input === 'object' ? input : {};
    const fallbackSource = defaults && typeof defaults === 'object' ? defaults : {};
    return {
        id: normalizeIdentifier(source.id),
        recordedAt: normalizeIsoTimestamp(source.recordedAt),
        profileId: normalizeText(source.profileId ?? fallbackSource.profileId, MAXIMUM_BUILD_ID_LENGTH),
        profileName: normalizeText(source.profileName ?? fallbackSource.profileName, MAXIMUM_NAME_LENGTH),
        kernelBuildId: normalizeText(source.kernelBuildId ?? fallbackSource.kernelBuildId, MAXIMUM_BUILD_ID_LENGTH),
        kernelMajor: normalizePositiveInteger(source.kernelMajor ?? fallbackSource.kernelMajor),
        platform: normalizeText(source.platform ?? fallbackSource.platform, MAXIMUM_PLATFORM_LENGTH),
        proxyMode: normalizeEnumValue(source.proxyMode ?? fallbackSource.proxyMode, PROXY_MODE_VALUES, 'direct'),
        pixelscanStatus: normalizeEnumValue(source.pixelscanStatus, PIXELSCAN_STATUS_VALUES, 'untested'),
        browserscanScore: normalizeBrowserscanScore(source.browserscanScore),
        creepjsGrade: normalizeText(source.creepjsGrade, MAXIMUM_GRADE_LENGTH),
        creepjsLies: normalizeCreepjsLies(source.creepjsLies),
        notes: normalizeText(source.notes, MAXIMUM_NOTES_LENGTH)
    };
}

function resolveBaselineFilePath(dataPath) {
    return path.join(String(dataPath || ''), FINGERPRINT_BASELINES_FILE_NAME);
}

function readFingerprintBaselines(dataPath) {
    const filePath = resolveBaselineFilePath(dataPath);
    try {
        if (!fs.existsSync(filePath)) return [];
        const parsed = fs.readJsonSync(filePath);
        const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.records) ? parsed.records : [];
        return items
            .filter(item => item && typeof item === 'object')
            .map(item => normalizeBaselineRecord(item))
            .slice(0, MAXIMUM_BASELINE_RECORDS);
    } catch {
        return [];
    }
}

function writeFingerprintBaselines(dataPath, records) {
    const filePath = resolveBaselineFilePath(dataPath);
    const temporaryPath = `${filePath}.${process.pid}.tmp`;
    fs.ensureDirSync(path.dirname(filePath));
    fs.writeJsonSync(temporaryPath, { version: BASELINE_FILE_VERSION, records }, { encoding: 'utf8' });
    try {
        fs.renameSync(temporaryPath, filePath);
    } catch {
        fs.copyFileSync(temporaryPath, filePath);
        fs.removeSync(temporaryPath);
    }
}

function saveFingerprintBaseline(dataPath, input, defaults) {
    const record = normalizeBaselineRecord(input, defaults);
    const records = [record, ...readFingerprintBaselines(dataPath)].slice(0, MAXIMUM_BASELINE_RECORDS);
    writeFingerprintBaselines(dataPath, records);
    return { record, records };
}

function deleteFingerprintBaseline(dataPath, recordId) {
    const targetId = normalizeText(recordId, MAXIMUM_BUILD_ID_LENGTH);
    const currentRecords = readFingerprintBaselines(dataPath);
    const records = currentRecords.filter(item => item.id !== targetId);
    const deleted = records.length !== currentRecords.length;
    if (deleted) writeFingerprintBaselines(dataPath, records);
    return { deleted, records };
}

module.exports = {
    FINGERPRINT_CHECK_SITES,
    FINGERPRINT_BASELINES_FILE_NAME,
    MAXIMUM_BASELINE_RECORDS,
    normalizeBaselineRecord,
    readFingerprintBaselines,
    saveFingerprintBaseline,
    deleteFingerprintBaseline
};
