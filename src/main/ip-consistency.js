const crypto = require('crypto');
const defaultHttpModule = require('http');
const defaultHttpsModule = require('https');

const CLOUDFLARE_PRIMARY_PATH = '/api/ip-geo';
const IPINFO_FALLBACK_URL = 'https://ipinfo.io/json';
const DEFAULT_TIMEOUT_MS = 8000;
const MAX_RESPONSE_BYTES = 128 * 1024;
const UNKNOWN_COUNTRY_CODES = new Set(['XX', 'T1']);
const JITTER_MIN_RADIUS_DEGREES = 0.008;
const JITTER_MAX_RADIUS_DEGREES = 0.032;
const JITTER_MIN_ACCURACY_METERS = 85;
const JITTER_MAX_ACCURACY_METERS = 320;
const HASH_SLOT_COUNT = 4;
const HASH_SLOT_BYTES = 4;

const normalizeTextValue = (value) => (value === undefined || value === null ? '' : String(value).trim());

const normalizeCountryCode = (value) => {
    const countryCode = normalizeTextValue(value).toUpperCase();
    return UNKNOWN_COUNTRY_CODES.has(countryCode) ? '' : countryCode;
};

const normalizeFiniteNumber = (value) => {
    if (value === undefined || value === null) return null;
    const numericText = String(value).trim();
    if (!numericText) return null;
    const numericValue = Number(numericText);
    return Number.isFinite(numericValue) ? numericValue : null;
};

const normalizeAccuracyNumber = (value) => {
    const numericValue = normalizeFiniteNumber(value);
    return numericValue !== null && numericValue > 0 ? numericValue : null;
};

const defaultResolveIpLanguage = () => 'en-US';

const defaultNormalizeLanguageList = (language, providedLanguages) => {
    if (Array.isArray(providedLanguages) && providedLanguages.length > 0) return providedLanguages.slice();
    const primaryLanguage = normalizeTextValue(language) || 'en-US';
    const shortLanguage = primaryLanguage.split('-')[0];
    return shortLanguage && shortLanguage !== primaryLanguage ? [primaryLanguage, shortLanguage] : [primaryLanguage];
};

const resolveLanguageSafely = (resolveIpLanguage, country) => {
    const resolver = typeof resolveIpLanguage === 'function' ? resolveIpLanguage : defaultResolveIpLanguage;
    const language = normalizeTextValue(resolver(country));
    return language || 'en-US';
};

const resolveLanguageListSafely = (normalizeLanguageList, language, providedLanguages) => {
    const normalizer = typeof normalizeLanguageList === 'function' ? normalizeLanguageList : defaultNormalizeLanguageList;
    const languages = normalizer(language, providedLanguages);
    return Array.isArray(languages) && languages.length > 0 ? languages.slice() : [language];
};

const resolveTimezoneSafely = (isValidTimezoneId, timezone) => {
    const timezoneText = normalizeTextValue(timezone);
    if (!timezoneText) return null;
    if (typeof isValidTimezoneId === 'function' && !isValidTimezoneId(timezoneText)) return null;
    return timezoneText;
};

const buildSnapshotLanguageFields = (country, providedLanguages, resolveIpLanguage, normalizeLanguageList) => {
    const language = resolveLanguageSafely(resolveIpLanguage, country);
    return {
        language,
        languages: resolveLanguageListSafely(normalizeLanguageList, language, providedLanguages)
    };
};

const parseCloudflareIpGeoSnapshot = (payload, resolveIpLanguage, normalizeLanguageList, isValidTimezoneId) => {
    if (!payload || payload.ok !== true || !payload.data || typeof payload.data !== 'object') return null;
    const snapshotData = payload.data;
    const ip = normalizeTextValue(snapshotData.ip);
    if (!ip) return null;

    const country = normalizeCountryCode(snapshotData.country);
    const latitude = normalizeFiniteNumber(snapshotData.latitude);
    const longitude = normalizeFiniteNumber(snapshotData.longitude);
    const hasCoordinatePair = latitude !== null && longitude !== null;
    const languageFields = buildSnapshotLanguageFields(
        country,
        null,
        resolveIpLanguage,
        normalizeLanguageList
    );

    return {
        ip,
        loc: hasCoordinatePair ? `${latitude},${longitude}` : '',
        latitude: hasCoordinatePair ? latitude : null,
        longitude: hasCoordinatePair ? longitude : null,
        accuracy: null,
        timezone: resolveTimezoneSafely(isValidTimezoneId, snapshotData.timezone),
        city: normalizeTextValue(snapshotData.city),
        region: normalizeTextValue(snapshotData.region),
        regionCode: normalizeTextValue(snapshotData.regionCode),
        postalCode: normalizeTextValue(snapshotData.postalCode),
        country,
        language: languageFields.language,
        languages: languageFields.languages,
        org: normalizeTextValue(snapshotData.asOrganization),
        asn: normalizeFiniteNumber(snapshotData.asn),
        colo: normalizeTextValue(snapshotData.colo),
        source: 'cloudflare-worker',
        updatedAt: Date.now()
    };
};

const parseIpInfoSnapshot = (payload, resolveIpLanguage, normalizeLanguageList, isValidTimezoneId) => {
    if (!payload || typeof payload !== 'object') return null;
    const ip = normalizeTextValue(payload.ip);
    if (!ip) return null;

    const [latitudeText, longitudeText] = normalizeTextValue(payload.loc).split(',');
    const parsedLatitude = normalizeFiniteNumber(latitudeText);
    const parsedLongitude = normalizeFiniteNumber(longitudeText);
    const hasCoordinatePair = parsedLatitude !== null && parsedLongitude !== null;
    const country = normalizeCountryCode(payload.country);
    const languageFields = buildSnapshotLanguageFields(
        country,
        null,
        resolveIpLanguage,
        normalizeLanguageList
    );

    return {
        ip,
        loc: hasCoordinatePair ? `${parsedLatitude},${parsedLongitude}` : '',
        latitude: hasCoordinatePair ? parsedLatitude : null,
        longitude: hasCoordinatePair ? parsedLongitude : null,
        accuracy: 100,
        timezone: resolveTimezoneSafely(isValidTimezoneId, payload.timezone),
        city: normalizeTextValue(payload.city),
        region: normalizeTextValue(payload.region),
        regionCode: '',
        postalCode: normalizeTextValue(payload.postal),
        country,
        language: languageFields.language,
        languages: languageFields.languages,
        org: normalizeTextValue(payload.org),
        asn: null,
        colo: '',
        source: 'ipinfo.io',
        updatedAt: Date.now()
    };
};

const readHashSlots = (hashSeed) => {
    const digest = crypto.createHash('sha256').update(hashSeed).digest();
    const slots = [];
    for (let slotIndex = 0; slotIndex < HASH_SLOT_COUNT; slotIndex += 1) {
        slots.push(digest.readUInt32BE(slotIndex * HASH_SLOT_BYTES) / 0x100000000);
    }
    return slots;
};

const clampValue = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));

const roundToFiveDecimals = (value) => Math.round(value * 100000) / 100000;

const applyDeterministicGeoJitter = (latitude, longitude, profileId, noiseSeed, ip) => {
    if (latitude === null || latitude === undefined || longitude === null || longitude === undefined) return null;
    if (!String(latitude).trim() || !String(longitude).trim()) return null;
    const parsedLatitude = Number(latitude);
    const parsedLongitude = Number(longitude);
    if (!Number.isFinite(parsedLatitude) || !Number.isFinite(parsedLongitude)) return null;

    const hashSeed = `${normalizeTextValue(profileId)}:${noiseSeed === undefined ? '' : noiseSeed}:${normalizeTextValue(ip)}`;
    const [angleSlot, radiusSlot, accuracySlot] = readHashSlots(hashSeed);
    const jitterAngle = angleSlot * Math.PI * 2;
    const jitterRadiusDegrees = JITTER_MIN_RADIUS_DEGREES +
        radiusSlot * (JITTER_MAX_RADIUS_DEGREES - JITTER_MIN_RADIUS_DEGREES);
    const accuracyMeters = Math.round(
        JITTER_MIN_ACCURACY_METERS +
        accuracySlot * (JITTER_MAX_ACCURACY_METERS - JITTER_MIN_ACCURACY_METERS)
    );

    const latitudeOffset = Math.cos(jitterAngle) * jitterRadiusDegrees;
    const longitudeOffset = Math.sin(jitterAngle) * jitterRadiusDegrees;

    return {
        latitude: roundToFiveDecimals(clampValue(parsedLatitude + latitudeOffset, -85, 85)),
        longitude: roundToFiveDecimals(clampValue(parsedLongitude + longitudeOffset, -180, 180)),
        rawLatitude: parsedLatitude,
        rawLongitude: parsedLongitude,
        accuracy: accuracyMeters,
        jitterRadiusDegrees: roundToFiveDecimals(jitterRadiusDegrees)
    };
};

const buildExitSummary = (snapshot) => ({
    ip: normalizeTextValue(snapshot && snapshot.ip),
    country: normalizeCountryCode(snapshot && snapshot.country),
    city: normalizeTextValue(snapshot && snapshot.city),
    timezone: normalizeTextValue(snapshot && snapshot.timezone)
});

const evaluateIpDrift = (previousCache, currentSnapshot) => {
    const previousIp = normalizeTextValue(previousCache && previousCache.ip);
    if (!previousIp) return { drifted: false, reason: 'initial' };

    const currentIp = normalizeTextValue(currentSnapshot && currentSnapshot.ip);
    if (!currentIp) return { drifted: false, reason: 'current-unavailable' };

    if (previousIp === currentIp) return { drifted: false, reason: 'same-ip' };

    const previousSummary = buildExitSummary(previousCache);
    const currentSummary = buildExitSummary(currentSnapshot);

    if (previousSummary.country && currentSummary.country && previousSummary.country !== currentSummary.country) {
        return {
            drifted: true,
            severity: 'country',
            reason: 'country-changed',
            previous: previousSummary,
            current: currentSummary
        };
    }

    if (previousSummary.timezone && currentSummary.timezone && previousSummary.timezone !== currentSummary.timezone) {
        return {
            drifted: true,
            severity: 'timezone',
            reason: 'timezone-changed',
            previous: previousSummary,
            current: currentSummary
        };
    }

    return {
        drifted: false,
        reason: 'same-region-rotation',
        previous: previousSummary,
        current: currentSummary
    };
};

const createIpDriftBlockedError = (driftResult) => {
    const driftPayload = {
        severity: normalizeTextValue(driftResult && driftResult.severity),
        reason: normalizeTextValue(driftResult && driftResult.reason),
        previous: buildExitSummary(driftResult && driftResult.previous),
        current: buildExitSummary(driftResult && driftResult.current)
    };
    const blockedError = new Error(`[IP_DRIFT_BLOCKED]${JSON.stringify(driftPayload)}`);
    blockedError.code = 'IP_DRIFT_BLOCKED';
    blockedError.status = 409;
    return blockedError;
};

const createIpGeoUnavailableError = (reasonText) => {
    const unavailableError = new Error(`[IP_GEO_UNAVAILABLE]${String(reasonText || 'Exit IP geo check failed')}`);
    unavailableError.code = 'IP_GEO_UNAVAILABLE';
    unavailableError.status = 503;
    return unavailableError;
};

const normalizeApiBaseUrl = (apiBaseUrl) => normalizeTextValue(apiBaseUrl).replace(/\/+$/, '');

const requestJsonPayload = (requestUrl, options) => new Promise((resolve, reject) => {
    const parsedUrl = new URL(requestUrl);
    const transport = parsedUrl.protocol === 'https:' ? options.httpsModule : options.httpModule;
    const requestOptions = {
        method: 'GET',
        headers: {
            'User-Agent': 'curl/8.7.1',
            Accept: 'application/json'
        }
    };
    if (options.proxyAgent) requestOptions.agent = options.proxyAgent;

    let rawText = '';
    const request = transport.get(requestUrl, requestOptions, (response) => {
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
            rawText += chunk;
            if (rawText.length > MAX_RESPONSE_BYTES) {
                request.destroy(new Error('response too large'));
            }
        });
        response.on('end', () => {
            const statusCode = Number(response.statusCode || 0);
            if (statusCode < 200 || statusCode >= 300) {
                reject(new Error(`HTTP ${statusCode}`));
                return;
            }
            try {
                resolve(JSON.parse(rawText));
            } catch (parseError) {
                reject(new Error('response is not valid JSON'));
            }
        });
    });
    request.setTimeout(options.timeoutMs, () => {
        request.destroy(new Error('request timeout'));
    });
    request.on('error', reject);
});

const fetchExitIpSnapshot = async (options = {}) => {
    const apiBaseUrl = normalizeApiBaseUrl(options.apiBaseUrl);
    const localPort = options.localPort ? String(options.localPort) : '';
    const timeoutMs = Number.isFinite(Number(options.timeoutMs)) && Number(options.timeoutMs) > 0
        ? Number(options.timeoutMs)
        : DEFAULT_TIMEOUT_MS;
    const httpModule = options.httpModule || defaultHttpModule;
    const httpsModule = options.httpsModule || defaultHttpsModule;
    const createProxyAgent = typeof options.createProxyAgent === 'function' ? options.createProxyAgent : null;
    const proxyAgent = localPort && createProxyAgent
        ? await Promise.resolve(createProxyAgent(`socks5h://127.0.0.1:${localPort}`))
        : null;

    const requestOptions = {
        localPort,
        timeoutMs,
        httpModule,
        httpsModule,
        proxyAgent
    };
    const resolveIpLanguage = options.resolveIpLanguage;
    const normalizeLanguageList = options.normalizeLanguageList;
    const isValidTimezoneId = options.isValidTimezoneId;
    const isSnapshotUsable = typeof options.isSnapshotUsable === 'function' ? options.isSnapshotUsable : null;
    const acceptSnapshot = (snapshot) => Boolean(snapshot) && (!isSnapshotUsable || isSnapshotUsable(snapshot) === true);
    const failureDetails = [];

    if (apiBaseUrl) {
        try {
            const primaryPayload = await requestJsonPayload(`${apiBaseUrl}${CLOUDFLARE_PRIMARY_PATH}`, requestOptions);
            const primarySnapshot = parseCloudflareIpGeoSnapshot(
                primaryPayload,
                resolveIpLanguage,
                normalizeLanguageList,
                isValidTimezoneId
            );
            if (acceptSnapshot(primarySnapshot)) return primarySnapshot;
            failureDetails.push(primarySnapshot
                ? 'primary=snapshot missing required geo fields'
                : 'primary=response missing exit ip');
        } catch (primaryError) {
            failureDetails.push(`primary=${primaryError && primaryError.message ? primaryError.message : 'request failed'}`);
        }
    } else {
        failureDetails.push('primary=api base url is empty');
    }

    try {
        const fallbackPayload = await requestJsonPayload(IPINFO_FALLBACK_URL, requestOptions);
        const fallbackSnapshot = parseIpInfoSnapshot(
            fallbackPayload,
            resolveIpLanguage,
            normalizeLanguageList,
            isValidTimezoneId
        );
        if (acceptSnapshot(fallbackSnapshot)) return fallbackSnapshot;
        failureDetails.push(fallbackSnapshot
            ? 'fallback=snapshot missing required geo fields'
            : 'fallback=response missing exit ip');
    } catch (fallbackError) {
        failureDetails.push(`fallback=${fallbackError && fallbackError.message ? fallbackError.message : 'request failed'}`);
    }

    const aggregatedError = new Error(failureDetails.join('; '));
    aggregatedError.code = 'IP_GEO_UNAVAILABLE';
    throw aggregatedError;
};

module.exports = {
    parseCloudflareIpGeoSnapshot,
    parseIpInfoSnapshot,
    applyDeterministicGeoJitter,
    fetchExitIpSnapshot,
    evaluateIpDrift,
    createIpDriftBlockedError,
    createIpGeoUnavailableError
};
