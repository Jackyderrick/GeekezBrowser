<template>
    <div v-show="uiStore.addModalVisible" class="modal-overlay" @mousedown.self="uiStore.closeAddModal">
        <div class="modal-content create-profile-modal">
            <div class="modal-header">
                <span>{{ $t('newProfile') }}</span>
                <button class="create-close" :aria-label="$t('cancel')" @click="uiStore.closeAddModal">✕</button>
            </div>

            <div class="modal-body" ref="modalBody">
                <section class="form-group">
                    <div class="group-title"><span class="group-index">1</span>{{ $t('createGroupBasic') }}</div>
                    <div class="form-grid two-cols">
                        <div class="form-field">
                            <label class="field-label">{{ $t('profileName') }}</label>
                            <input v-model="form.name" type="text" spellcheck="false" autocomplete="off" :placeholder="$t('createNamePlaceholder')">
                        </div>
                        <div class="form-field">
                            <label class="field-label">{{ $t('tagsLabel') }}</label>
                            <input v-model="form.tags" type="text" spellcheck="false" autocomplete="off" :placeholder="$t('createTagsPlaceholder')">
                        </div>
                    </div>
                    <div class="form-field">
                        <label class="field-label">{{ $t('profileNotesLabel') }}</label>
                        <textarea v-model="form.notes" rows="2" class="compact-textarea" :placeholder="$t('profileNotesPlaceholder')" spellcheck="false" autocomplete="off"></textarea>
                    </div>
                </section>

                <section class="form-group">
                    <div class="group-title"><span class="group-index">2</span>{{ $t('createGroupLogin') }}</div>
                    <div class="form-field">
                        <label class="field-label">{{ $t('startupUrlsLabel') }}</label>
                        <textarea v-model="startupUrlsText" rows="2" class="compact-textarea" spellcheck="false" autocomplete="off" :placeholder="$t('startupUrlsPlaceholder')"></textarea>
                        <p class="field-hint">{{ $t('startupUrlsHint') }}</p>
                    </div>
                    <div class="form-field">
                        <label class="field-label">{{ $t('initialCookieLabel') }}</label>
                        <textarea v-model="initialCookieText" rows="3" class="cookie-textarea" spellcheck="false" autocomplete="off" :placeholder="$t('cookieInputPlaceholder')"></textarea>
                        <div class="cookie-toolbar">
                            <button class="outline" @click="openCookieFilePicker">{{ $t('cookiePickFile') }}</button>
                            <input ref="cookieFileInput" class="hidden-file-input" type="file" accept=".json,.txt,.cookies" @change="loadInitialCookieFile">
                            <span class="cookie-toolbar-hint">{{ $t('initialCookieHint') }}</span>
                        </div>
                    </div>
                    <div class="form-field">
                        <label class="field-label">{{ $t('cookieDefaultUrl') }}</label>
                        <input v-model="initialCookieDefaultUrl" type="text" spellcheck="false" autocomplete="off" :placeholder="$t('cookieDefaultUrlPlaceholder')">
                        <p class="field-hint">{{ $t('cookieDefaultUrlHint') }}</p>
                    </div>
                </section>

                <section class="form-group">
                    <div class="group-title"><span class="group-index">3</span>{{ $t('createGroupProxy') }}</div>
                    <div class="segment-control">
                        <button
                            v-for="mode in proxyModes"
                            :key="mode.value"
                            class="segment-button"
                            :class="{ active: proxyMode === mode.value }"
                            @click="proxyMode = mode.value"
                        >{{ $t(mode.labelKey) }}</button>
                    </div>

                    <div v-if="proxyMode === 'direct'" class="proxy-direct-note">{{ $t('proxyDirectHint') }}</div>

                    <div v-if="proxyMode === 'custom'" class="form-field">
                        <textarea v-model="customProxyText" rows="3" class="compact-textarea" spellcheck="false" autocomplete="off" :placeholder="$t('customProxyPlaceholder')"></textarea>
                        <p class="field-hint">{{ customProxyLines.length > 1 ? `${$t('batchWillCreatePrefix')}${customProxyLines.length}${$t('batchWillCreateSuffix')}` : $t('batchHint') }}</p>
                    </div>

                    <div v-if="proxyMode === 'existing'" class="form-field">
                        <select v-model="selectedProxyNodeId">
                            <option value="">{{ $t('selectProxyNodePlaceholder') }}</option>
                            <option v-for="node in availableProxyNodes" :key="node.id" :value="node.id">
                                {{ node.remark || node.url }}
                            </option>
                        </select>
                        <p v-if="!availableProxyNodes.length" class="field-hint">{{ $t('noProxyNodesHint') }}</p>
                    </div>

                    <div class="proxy-test-row">
                        <button
                            type="button"
                            class="outline proxy-test-button"
                            :disabled="proxyTestState.testing || proxyMode === 'direct'"
                            data-action="test-proxy-connectivity"
                            @click="handleTestProxyConnectivity"
                        >{{ proxyTestState.testing ? $t('proxyUxTesting') : $t('proxyUxTestConnection') }}</button>
                        <span v-if="proxyMode === 'direct'" class="proxy-test-hint">{{ $t('proxyUxTestDirectSkipped') }}</span>
                    </div>
                    <div
                        v-if="proxyTestState.summary || proxyTestState.lines.length"
                        class="proxy-test-result"
                        :class="proxyTestState.tone"
                        data-proxy-test-result="true"
                    >
                        <div v-if="proxyTestState.summary" class="proxy-test-summary">{{ proxyTestState.summary }}</div>
                        <div
                            v-for="row in proxyTestState.lines"
                            :key="row.line"
                            class="proxy-test-line"
                            :class="row.ok ? 'ok' : 'failed'"
                        >{{ row.text }}</div>
                    </div>
                </section>

                <section class="form-group advanced-group">
                    <button class="group-toggle" @click="advancedExpanded = !advancedExpanded">
                        <span class="group-title inline-title"><span class="group-index">4</span>{{ $t('createGroupAdvanced') }}</span>
                        <span class="toggle-caret" :class="{ expanded: advancedExpanded }">▾</span>
                    </button>
                    <div v-if="advancedExpanded" class="advanced-body">
                        <div class="form-field">
                            <label class="field-label">{{ $t('timezoneLabel') }}</label>
                            <div class="timezone-wrapper">
                                <input v-model="timezoneSearch" type="text" autocomplete="off" @focus="showTimezoneList = true">
                                <div v-if="showTimezoneList" class="timezone-dropdown active">
                                    <div v-for="tz in filteredTimezones" :key="tz" class="timezone-item" @click="selectTimezone(tz)">{{ tz }}</div>
                                </div>
                            </div>
                        </div>

                        <div class="form-field">
                            <label class="field-label">{{ $t('locationLabel') }}</label>
                            <div class="timezone-wrapper">
                                <input v-model="citySearch" type="text" autocomplete="off" @focus="showCityList = true">
                                <div v-if="showCityList" class="timezone-dropdown active">
                                    <div v-for="city in filteredCities" :key="city.name" class="timezone-item" @click="selectCity(city)">{{ city.name }}</div>
                                </div>
                            </div>
                        </div>

                        <div class="form-field">
                            <label class="field-label">{{ $t('languageLabel') }}</label>
                            <div class="timezone-wrapper">
                                <input v-model="languageSearch" type="text" autocomplete="off" @focus="showLanguageList = true">
                                <div v-if="showLanguageList" class="timezone-dropdown active">
                                    <div v-for="lang in filteredLanguages" :key="lang.code" class="timezone-item" @click="selectLanguage(lang)">{{ lang.name }} ({{ lang.code }})</div>
                                </div>
                            </div>
                        </div>

                        <div class="form-grid two-cols">
                            <div class="form-field">
                                <label class="field-label">{{ $t('screenRes') }}</label>
                                <div class="form-grid two-cols tight">
                                    <input v-model.number="form.resW" type="number" placeholder="W">
                                    <input v-model.number="form.resH" type="number" placeholder="H">
                                </div>
                            </div>
                            <div class="form-field">
                                <label class="field-label">{{ $t('preProxySetting') }}</label>
                                <select v-model="form.preProxyOverride">
                                    <option value="default">{{ $t('optDefault') }}</option>
                                    <option value="on">{{ $t('optOn') }}</option>
                                    <option value="off">{{ $t('optOff') }}</option>
                                </select>
                            </div>
                        </div>

                        <template v-if="showUaWebglModify">
                            <div class="form-field">
                                <label class="field-label">{{ $t('browserVersionPresetLabel') }}</label>
                                <select v-model="form.browserVersionPreset">
                                    <option v-for="opt in browserVersionPresetOptions" :key="opt.value" :value="opt.value">{{ getOptionLabel(opt) }}</option>
                                </select>
                            </div>
                            <div class="form-field">
                                <label class="field-label">{{ $t('webglProfileLabel') }}</label>
                                <select v-model="form.webglProfile">
                                    <option v-for="opt in webglProfileOptions" :key="opt.value" :value="opt.value">{{ getOptionLabel(opt) }}</option>
                                </select>
                            </div>
                        </template>

                        <div v-if="customLaunchArgsEnabled" class="form-field">
                            <label class="field-label" for="create-profile-launch-args">{{ $t('customArgsLabel') }}</label>
                            <textarea id="create-profile-launch-args" v-model="launchArgumentsText" rows="2" class="compact-textarea" placeholder="--start-maximized" spellcheck="false" autocomplete="off"></textarea>
                            <p class="field-hint">{{ $t('customArgsHint') }}</p>
                        </div>
                        <p class="field-hint">{{ $t('autoFingerprint') }}</p>
                    </div>
                </section>
            </div>

            <div v-if="formNotice.text" class="form-notice" :class="formNotice.kind" role="alert">
                <span>{{ formNotice.text }}</span>
                <button v-if="formNotice.upgrade" class="outline notice-action" @click="openUpgradeFromNotice">{{ $t('upgradePlan') }}</button>
            </div>

            <div class="modal-footer">
                <button class="outline" @click="uiStore.closeAddModal">{{ $t('cancel') }}</button>
                <button v-if="!isBatchCreateMode" class="outline" :disabled="isSaving" data-action="save-only" @click="handleSave({ launchAfterCreate: false })">{{ $t('onboardSaveOnly') }}</button>
                <button class="primary" :disabled="isSaving" data-action="create-primary" @click="handleSave({ launchAfterCreate: !isBatchCreateMode })">{{ isSaving ? '...' : primaryCreateLabel }}</button>
            </div>
        </div>
    </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onUnmounted, watch, nextTick } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';
import { useProxyStore } from '../store/useProxyStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { profileService } from '../services/profile.service';
import { proxyService } from '../services/proxy.service';
import { getProxyRemark, getUnsupportedXrayInsecureWarning } from '../utils/helpers';
import { getBrowserVersionPresetOptions, getWebglProfileOptions, getOptionLabel } from '../utils/fingerprintOptions';
import { promptCloudGuard, resolveCloudGuardError, resolveQuotaPrompt } from '../utils/cloudGuard';
import { promptIpGuard, resolveIpGuardError } from '../utils/ipGuard';

const browserVersionPresetOptions = computed(() => getBrowserVersionPresetOptions());
const webglProfileOptions = computed(() => getWebglProfileOptions());

const uiStore = useUIStore();
const profileStore = useProfileStore();
const proxyStore = useProxyStore();
const cloudAuthStore = useCloudAuthStore();

const isSaving = ref(false);
const profileSettings = ref({});
const showUaWebglModify = ref(false);
const customLaunchArgsEnabled = computed(() => !!profileSettings.value?.enableCustomArgs);
const advancedExpanded = ref(false);

const proxyModes = [
    { value: 'direct', labelKey: 'proxyModeDirect' },
    { value: 'custom', labelKey: 'proxyModeCustom' },
    { value: 'existing', labelKey: 'proxyModeExisting' }
];

const proxyMode = ref('direct');
const customProxyText = ref('');
const selectedProxyNodeId = ref('');
const startupUrlsText = ref('');
const initialCookieText = ref('');
const initialCookieDefaultUrl = ref('');
const cookieFileInput = ref(null);
const modalBody = ref(null);
const launchArgumentsText = ref('');
const formNotice = ref({ kind: '', text: '', upgrade: false });
const recommendedUpgradeOfferId = ref('');
const proxyTestState = ref({ testing: false, tone: '', summary: '', lines: [] });

const form = reactive({
    name: '',
    tags: '',
    notes: '',
    timezone: 'Auto',
    city: 'Auto (IP Based)',
    language: 'auto',
    preProxyOverride: 'default',
    resW: null,
    resH: null,
    geolocation: null,
    browserVersionPreset: 'none',
    webglProfile: 'none'
});

const customProxyLines = computed(() => String(customProxyText.value || '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean));

const availableProxyNodes = computed(() => (proxyStore.settings.preProxies || [])
    .filter(node => node && node.id && String(node.url || '').trim()));

const batchCount = computed(() => proxyMode.value === 'custom' ? customProxyLines.value.length : 1);
const isBatchCreateMode = computed(() => proxyMode.value === 'custom' && customProxyLines.value.length > 1);

const translate = (key) => (window.t ? window.t(key) : key);

function translateWithParams(key, params) {
    let text = String(translate(key));
    Object.entries(params || {}).forEach(([name, value]) => {
        text = text.split(`{${name}}`).join(String(value));
    });
    return text;
}

const primaryCreateLabel = computed(() => {
    if (isBatchCreateMode.value) {
        return translateWithParams('onboardBatchCreate', { count: customProxyLines.value.length });
    }
    return translate('onboardCreateAndLaunch');
});

function showNotice(kind, text, upgrade = false) {
    formNotice.value = { kind, text, upgrade };
}

function parseBrowserVersionPreset(preset) {
    if (!preset || preset === 'none') return { uaMode: 'none', browserType: 'auto', browserMajorVersion: 'auto' };
    if (preset === 'auto') return { uaMode: 'spoof', browserType: 'auto', browserMajorVersion: 'auto' };
    const [, majorRaw] = String(preset).split(':');
    const major = Number(majorRaw);
    if (!Number.isFinite(major)) return { uaMode: 'none', browserType: 'auto', browserMajorVersion: 'auto' };
    return { uaMode: 'spoof', browserType: 'chrome', browserMajorVersion: major };
}

const AUTO_TIMEZONE_LABEL = 'Auto (IP Based)';
const LEGACY_AUTO_TIMEZONE_LABEL = 'Auto (No Change)';
const AUTO_CITY = { name: 'Auto (IP Based)', lat: null, lng: null };
const AUTO_LANGUAGE_LABEL = 'Auto (IP Based)';
const NO_OVERRIDE_VALUE = 'none';
const NO_OVERRIDE_LABEL = 'Do Not Modify (Browser Default)';
const NO_OVERRIDE_CITY = { name: NO_OVERRIDE_LABEL, lat: null, lng: null, noOverride: true };

const timezoneSearch = ref(AUTO_TIMEZONE_LABEL);
const showTimezoneList = ref(false);
const citySearch = ref('Auto (IP Based)');
const showCityList = ref(false);
const languageSearch = ref(AUTO_LANGUAGE_LABEL);
const showLanguageList = ref(false);

const allTimezones = window.TIMEZONES || [];
const allCities = [AUTO_CITY, NO_OVERRIDE_CITY, ...(window.CITY_DATA || [])];
const allLanguages = window.LANGUAGE_DATA || [
    { name: AUTO_LANGUAGE_LABEL, code: 'auto' },
    { name: NO_OVERRIDE_LABEL, code: NO_OVERRIDE_VALUE },
    { name: 'English (US)', code: 'en-US' }
];

const filteredTimezones = computed(() => {
    const text = timezoneSearch.value.toLowerCase();
    return allTimezones.filter(timezone => timezone.toLowerCase().includes(text)).slice(0, 50);
});

const filteredCities = computed(() => {
    const text = citySearch.value.toLowerCase();
    return allCities.filter(city => city.name.toLowerCase().includes(text)).slice(0, 50);
});

const filteredLanguages = computed(() => allLanguages.filter(language =>
    language.name.toLowerCase().includes(languageSearch.value.toLowerCase()) ||
    language.code.toLowerCase().includes(languageSearch.value.toLowerCase()) ||
    (language.code === 'auto' && 'auto (system default)'.includes(languageSearch.value.toLowerCase()))
));

function selectTimezone(timezone) {
    if (timezone === NO_OVERRIDE_LABEL) {
        form.timezone = NO_OVERRIDE_VALUE;
        timezoneSearch.value = NO_OVERRIDE_LABEL;
        showTimezoneList.value = false;
        return;
    }
    const isAuto = timezone === AUTO_TIMEZONE_LABEL || timezone === LEGACY_AUTO_TIMEZONE_LABEL || timezone === 'Auto';
    form.timezone = isAuto ? 'Auto' : timezone;
    timezoneSearch.value = isAuto ? AUTO_TIMEZONE_LABEL : timezone;
    showTimezoneList.value = false;
}

function selectCity(city) {
    if (city.noOverride || city.name === NO_OVERRIDE_LABEL) {
        form.city = NO_OVERRIDE_VALUE;
        form.geolocation = null;
        citySearch.value = NO_OVERRIDE_LABEL;
    } else if (city.name === 'Auto (IP Based)') {
        form.city = null;
        form.geolocation = null;
        citySearch.value = 'Auto (IP Based)';
    } else {
        form.city = city.name;
        form.geolocation = { latitude: city.lat, longitude: city.lng, accuracy: 100 };
        citySearch.value = city.name;
    }
    showCityList.value = false;
}

function selectLanguage(language) {
    form.language = language.code;
    languageSearch.value = language.code === 'auto'
        ? AUTO_LANGUAGE_LABEL
        : (language.code === NO_OVERRIDE_VALUE ? NO_OVERRIDE_LABEL : language.name);
    showLanguageList.value = false;
}

function handleGlobalClick(event) {
    if (!event.target.closest('.timezone-wrapper')) {
        showTimezoneList.value = false;
        showCityList.value = false;
        showLanguageList.value = false;
    }
}

watch(() => uiStore.addModalVisible, async (visible) => {
    if (!visible) return;
    Object.assign(form, {
        name: '',
        tags: '',
        notes: '',
        timezone: 'Auto',
        city: 'Auto (IP Based)',
        language: 'auto',
        preProxyOverride: 'default',
        resW: null,
        resH: null,
        geolocation: null,
        browserVersionPreset: 'none',
        webglProfile: 'none'
    });
    proxyMode.value = 'direct';
    customProxyText.value = '';
    selectedProxyNodeId.value = '';
    startupUrlsText.value = '';
    initialCookieText.value = '';
    initialCookieDefaultUrl.value = '';
    launchArgumentsText.value = '';
    advancedExpanded.value = false;
    recommendedUpgradeOfferId.value = '';
    proxyTestState.value = { testing: false, tone: '', summary: '', lines: [] };
    showNotice('', '');
    timezoneSearch.value = AUTO_TIMEZONE_LABEL;
    citySearch.value = 'Auto (IP Based)';
    languageSearch.value = AUTO_LANGUAGE_LABEL;
    if (cookieFileInput.value) cookieFileInput.value.value = '';
    await nextTick();
    if (modalBody.value) modalBody.value.scrollTop = 0;
    await Promise.all([proxyStore.loadSettings(), cloudAuthStore.loadPlans()]);
    try {
        const loadedSettings = await window.electronAPI.getSettings();
        profileSettings.value = loadedSettings || {};
        showUaWebglModify.value = !!profileSettings.value.enableUaWebglModify;
    } catch {
        profileSettings.value = {};
        showUaWebglModify.value = false;
    }
});

function plainTags(value) {
    return String(value || '').split(/[,，]/).map(item => item.trim()).filter(Boolean);
}

function plainScreen(width, height) {
    return width && height ? { width: Number(width), height: Number(height) } : null;
}

function plainGeolocation(value) {
    if (!value || typeof value !== 'object') return null;
    const latitude = Number(value.latitude);
    const longitude = Number(value.longitude);
    const accuracy = Number(value.accuracy);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    return { latitude, longitude, accuracy: Number.isFinite(accuracy) ? accuracy : 100 };
}

function isValidHttpUrl(value) {
    try {
        const parsed = new URL(String(value).trim());
        return ['http:', 'https:'].includes(parsed.protocol);
    } catch {
        return false;
    }
}

function parseStartupUrls() {
    const lines = String(startupUrlsText.value || '')
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean);
    return { urls: lines, invalid: lines.filter(line => !isValidHttpUrl(line)) };
}

function resolveProxyStrings() {
    if (proxyMode.value === 'direct') return [''];
    if (proxyMode.value === 'existing') {
        const selectedNode = availableProxyNodes.value.find(node => node.id === selectedProxyNodeId.value);
        return [String(selectedNode?.url || '').trim()];
    }
    return customProxyLines.value.slice();
}

function openCookieFilePicker() {
    cookieFileInput.value?.click();
}

async function loadInitialCookieFile(event) {
    const selectedFile = event.target?.files?.[0];
    if (!selectedFile) return;
    try {
        initialCookieText.value = String(await selectedFile.text() || '');
        showNotice('success', `${translate('cookieFileLoaded')} ${selectedFile.name}`);
    } catch (error) {
        showNotice('error', `${translate('cookieFileReadFailed')} ${error.message || error}`);
    } finally {
        event.target.value = '';
    }
}

function buildCreateProfilePayload({ name, proxyStr, tags, browserPreset, startupUrls }) {
    return {
        name,
        proxyStr,
        tags,
        startupUrls,
        notes: String(form.notes || ''),
        timezone: form.timezone,
        city: form.city || null,
        geolocation: plainGeolocation(form.geolocation),
        language: form.language,
        screen: plainScreen(form.resW, form.resH),
        uaMode: browserPreset.uaMode,
        preProxyOverride: form.preProxyOverride,
        customArgs: String(launchArgumentsText.value || ''),
        browserType: browserPreset.browserType,
        browserMajorVersion: browserPreset.browserMajorVersion,
        webglProfile: form.webglProfile
    };
}

function buildProfileName(index, total, proxyStr) {
    if (!form.name) {
        try {
            return getProxyRemark(proxyStr) || `Profile-${String(index + 1).padStart(2, '0')}`;
        } catch {
            return `Profile-${String(index + 1).padStart(2, '0')}`;
        }
    }
    return total === 1 ? form.name : `${form.name}-${String(index + 1).padStart(2, '0')}`;
}

function buildQuotaPromptContext(additionalCount) {
    return {
        code: 'PROFILE_LIMIT_EXCEEDED',
        currentProfiles: profileStore.profiles.length,
        maxProfiles: Number(cloudAuthStore.maxProfiles) || 0,
        additionalCount,
        planOffers: cloudAuthStore.offers || [],
        currentPlanId: cloudAuthStore.state?.entitlement?.planId || ''
    };
}

function assertQuotaAllows(count) {
    if (!cloudAuthStore.isLoggedIn) {
        recommendedUpgradeOfferId.value = '';
        showNotice('error', translate('createLoginRequired'), true);
        return false;
    }
    const limit = Number(cloudAuthStore.maxProfiles) || 0;
    if (limit > 0 && profileStore.profiles.length + count > limit) {
        const quotaPrompt = resolveQuotaPrompt(buildQuotaPromptContext(count));
        recommendedUpgradeOfferId.value = quotaPrompt.recommendedOffer?.id || '';
        let quotaText = quotaPrompt.summaryText || translate('cloudProfileLimit');
        if (quotaPrompt.recommendedOffer) {
            const recommendedText = translateWithParams('quotaUxRecommendedOffer', {
                plan: quotaPrompt.recommendedOffer.name,
                target: quotaPrompt.recommendedOffer.maxProfiles
            });
            quotaText = `${quotaText} · ${recommendedText}`;
        }
        showNotice('error', quotaText, true);
        return false;
    }
    recommendedUpgradeOfferId.value = '';
    return true;
}

function openUpgradeFromNotice() {
    cloudAuthStore.requestAccountModalTab('upgrade', recommendedUpgradeOfferId.value);
    uiStore.openCloudAccount();
}

async function handleTestProxyConnectivity() {
    if (proxyTestState.value.testing) return;
    if (proxyMode.value === 'direct') {
        proxyTestState.value = { testing: false, tone: 'info', summary: translate('proxyUxTestDirectSkipped'), lines: [] };
        return;
    }
    if (proxyMode.value === 'existing') {
        const selectedNode = availableProxyNodes.value.find(node => node.id === selectedProxyNodeId.value);
        if (!selectedNode) {
            proxyTestState.value = { testing: false, tone: 'error', summary: translate('proxyUxTestSelectNode'), lines: [] };
            return;
        }
        proxyTestState.value = { testing: true, tone: '', summary: '', lines: [] };
        try {
            const res = await proxyStore.testLatency(selectedNode.id);
            const failed = !res || res.success === false || Number(res.latency) < 0;
            const reason = failed ? (res?.error || res?.msg || 'Fail') : '';
            proxyTestState.value = {
                testing: false,
                tone: failed ? 'error' : 'success',
                summary: failed
                    ? translateWithParams('proxyUxTestSingleFailed', { reason })
                    : translateWithParams('proxyUxTestSingleOk', { latency: res.latency }),
                lines: []
            };
        } finally {
            proxyTestState.value = { ...proxyTestState.value, testing: false };
        }
        return;
    }
    const proxyLines = customProxyLines.value;
    if (proxyLines.length === 0) {
        proxyTestState.value = { testing: false, tone: 'error', summary: translate('proxyUxTestNoProxy'), lines: [] };
        return;
    }
    proxyTestState.value = { testing: true, tone: '', summary: '', lines: [] };
    try {
        const results = await Promise.all(proxyLines.map(async (url, index) => ({
            line: index + 1,
            res: await proxyService.testLatency(url)
        })));
        let okCount = 0;
        const rows = results.map(({ line, res }) => {
            const failed = !res || res.success === false || Number(res.latency) < 0;
            if (!failed) okCount += 1;
            const reason = failed ? (res?.error || res?.msg || 'Fail') : '';
            return {
                line,
                ok: !failed,
                text: failed
                    ? translateWithParams('proxyUxTestLineFailed', { line, reason })
                    : translateWithParams('proxyUxTestLineOk', { line, latency: res.latency })
            };
        });
        proxyTestState.value = {
            testing: false,
            tone: okCount === results.length ? 'success' : (okCount === 0 ? 'error' : 'info'),
            summary: translateWithParams('proxyUxTestSummary', { ok: okCount, total: results.length }),
            lines: rows
        };
    } finally {
        proxyTestState.value = { ...proxyTestState.value, testing: false };
    }
}

async function launchCreatedProfile(profileId) {
    const result = await profileService.launch(profileId);
    if (result.success) return;
    const ipGuardResult = resolveIpGuardError(result.message);
    if (promptIpGuard(uiStore, ipGuardResult, () => launchCreatedProfile(profileId))) return;
    const guardResult = resolveCloudGuardError(result.message);
    if (guardResult?.code === 'PROFILE_LIMIT_EXCEEDED') {
        const quotaPrompt = resolveQuotaPrompt(buildQuotaPromptContext(1));
        recommendedUpgradeOfferId.value = quotaPrompt.recommendedOffer?.id || '';
        cloudAuthStore.requestAccountModalTab('upgrade', recommendedUpgradeOfferId.value);
        promptCloudGuard(uiStore, guardResult, { message: quotaPrompt.summaryText || guardResult.message });
        return;
    }
    if (promptCloudGuard(uiStore, guardResult)) return;
    uiStore.showAlert(result.message);
}

onMounted(() => {
    window.addEventListener('mousedown', handleGlobalClick);
});

onUnmounted(() => {
    window.removeEventListener('mousedown', handleGlobalClick);
});

async function handleSave(options = {}) {
    const launchAfterCreate = options?.launchAfterCreate === true;
    showNotice('', '');
    const startupResult = parseStartupUrls();
    if (startupResult.invalid.length) {
        showNotice('error', `${translate('startupUrlsInvalid')} ${startupResult.invalid[0]}`);
        return;
    }

    const proxyStrings = resolveProxyStrings();
    if (proxyMode.value === 'custom' && proxyStrings.length === 0) {
        showNotice('error', translate('customProxyRequired'));
        return;
    }
    if (proxyMode.value === 'existing' && !proxyStrings[0]) {
        showNotice('error', translate('selectProxyNodeRequired'));
        return;
    }

    const hasInitialCookies = String(initialCookieText.value || '').trim().length > 0;
    if (proxyStrings.length > 1 && hasInitialCookies) {
        showNotice('error', translate('batchCookieConflict'));
        return;
    }
    if (!assertQuotaAllows(proxyStrings.length)) return;

    isSaving.value = true;
    try {
        const tags = plainTags(form.tags);
        const browserPreset = parseBrowserVersionPreset(form.browserVersionPreset);
        let firstCreatedProfile = null;
        let createdCount = 0;

        for (const [index, proxyStr] of proxyStrings.entries()) {
            const name = buildProfileName(index, proxyStrings.length, proxyStr);
            const payload = buildCreateProfilePayload({ name, proxyStr, tags, browserPreset, startupUrls: startupResult.urls });
            const createdProfile = await profileService.saveProfile(JSON.parse(JSON.stringify(payload)));
            if (!firstCreatedProfile) firstCreatedProfile = createdProfile;
            createdCount += 1;
        }

        if (hasInitialCookies && firstCreatedProfile?.id) {
            try {
                await profileService.importCookies(
                    firstCreatedProfile.id,
                    initialCookieText.value,
                    initialCookieDefaultUrl.value.trim(),
                    true
                );
            } catch (cookieError) {
                await profileService.deleteProfile(firstCreatedProfile.id).catch(() => {});
                await profileStore.loadProfiles().catch(() => {});
                throw cookieError;
            }
        }

        await profileStore.loadProfiles();
        uiStore.closeAddModal();
        const insecureWarning = getUnsupportedXrayInsecureWarning(proxyStrings.filter(Boolean));
        if (launchAfterCreate && createdCount === 1 && firstCreatedProfile?.id) {
            await launchCreatedProfile(firstCreatedProfile.id);
            if (insecureWarning) uiStore.showAlert(insecureWarning);
            return;
        }
        if (createdCount > 1 || insecureWarning) {
            const parts = [];
            if (createdCount > 1) parts.push(`${translate('batchCreatedPrefix')}${createdCount}${translate('batchCreatedSuffix')}`);
            if (insecureWarning) parts.push(insecureWarning);
            uiStore.showAlert(parts.join('\n\n'));
        }
    } catch (error) {
        showNotice('error', `${translate('createFailed')} ${error.message || error}`);
    } finally {
        isSaving.value = false;
    }
}
</script>

<style scoped>
.create-profile-modal {
    width: 680px;
}

.create-close {
    width: 26px;
    height: 26px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 14px;
}

.form-group {
    margin-bottom: 12px;
    padding: 12px 14px;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
}

.group-title {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-primary);
}

.group-index {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    border-radius: 5px;
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 11px;
}

.form-grid.two-cols {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
}

.form-grid.two-cols.tight {
    gap: 5px;
}

.form-field {
    margin-bottom: 4px;
}

.field-label {
    display: block;
    margin-bottom: 5px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-secondary);
}

.field-hint {
    margin: -4px 0 8px;
    font-size: 10px;
    line-height: 1.5;
    color: var(--text-muted);
}

.compact-textarea {
    min-height: 46px;
    resize: vertical;
}

.cookie-textarea {
    min-height: 68px;
    resize: vertical;
    font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
    font-size: 11px;
    line-height: 1.5;
}

.cookie-toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: -4px 0 10px;
}

.cookie-toolbar-hint {
    font-size: 10px;
    color: var(--text-muted);
}

.hidden-file-input {
    display: none;
}

.segment-control {
    display: flex;
    gap: 6px;
    margin-bottom: 12px;
    padding: 3px;
    background: var(--surface-hover);
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
}

.segment-button {
    flex: 1;
    height: 28px;
    border: none;
    background: transparent;
    color: var(--text-secondary);
    font-size: 11px;
}

.segment-button.active {
    background: var(--card-bg);
    color: var(--accent);
    font-weight: 600;
    box-shadow: var(--shadow-card);
}

.proxy-direct-note {
    padding: 10px 12px;
    border-radius: var(--radius-control);
    background: var(--surface-hover);
    color: var(--text-secondary);
    font-size: 11px;
}

.proxy-test-row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 4px;
}

.proxy-test-button {
    height: 28px;
    padding: 0 10px;
    font-size: 11px;
}

.proxy-test-hint {
    font-size: 10px;
    color: var(--text-muted);
}

.proxy-test-result {
    margin-top: 6px;
    padding: 8px 10px;
    border-radius: var(--radius-control);
    border: 1px solid var(--border);
    background: var(--surface-hover);
    font-size: 10.5px;
    line-height: 1.5;
    color: var(--text-secondary);
}

.proxy-test-result.success {
    border-color: #B7EBC1;
    background: var(--success-soft);
    color: #00701F;
}

.proxy-test-result.error {
    border-color: #FBC9C2;
    background: var(--danger-soft);
    color: #B42318;
}

.proxy-test-summary {
    font-weight: 600;
}

.proxy-test-line.ok {
    color: #00701F;
}

.proxy-test-line.failed {
    color: #B42318;
}

.advanced-group {
    padding: 0;
}

.group-toggle {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    height: 40px;
    padding: 0 14px;
    border: none;
    background: transparent;
    text-align: left;
}

.inline-title {
    margin: 0;
}

.toggle-caret {
    color: var(--text-muted);
    font-size: 12px;
    transition: transform 0.16s ease;
}

.toggle-caret.expanded {
    transform: rotate(180deg);
}

.advanced-body {
    padding: 4px 14px 12px;
    border-top: 1px solid var(--border);
}

.timezone-wrapper {
    position: relative;
}

.timezone-dropdown {
    position: absolute;
    z-index: 20;
    top: 100%;
    left: 0;
    width: 100%;
    max-height: 168px;
    overflow-y: auto;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
    box-shadow: var(--shadow-pop);
}

.timezone-item {
    padding: 6px 10px;
    font-size: 11px;
    cursor: pointer;
}

.timezone-item:hover {
    background: var(--surface-hover);
}

.form-notice {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-top: 10px;
    padding: 9px 12px;
    border-radius: var(--radius-control);
    font-size: 11px;
    line-height: 1.5;
    word-break: break-word;
}

.form-notice.error {
    color: #B42318;
    background: var(--danger-soft);
    border: 1px solid #FBC9C2;
}

.form-notice.success {
    color: #00701F;
    background: var(--success-soft);
    border: 1px solid #B7EBC1;
}

.notice-action {
    flex-shrink: 0;
    height: 24px;
    padding: 0 10px;
    font-size: 11px;
}
</style>
