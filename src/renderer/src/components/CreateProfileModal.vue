<template>
    <div v-show="uiStore.addModalVisible" class="modal-overlay" @mousedown.self="uiStore.closeAddModal">
        <div class="modal-content create-profile-modal">
            <div class="modal-header">
                <span>{{ $t('newProfile') }}</span>
                <button class="create-close" :aria-label="$t('cancel')" @click="uiStore.closeAddModal">✕</button>
            </div>

            <div class="modal-body" ref="modalBody">
                <section class="form-group" data-section="environment-network">
                    <div class="group-title"><span class="group-index">1</span>{{ $t('formUxSectionEnvironment') }}</div>

                    <div class="form-field" data-field="profile-name">
                        <div class="field-label-row">
                            <label class="field-label">{{ $t('profileName') }}</label>
                            <button
                                type="button"
                                class="supplement-toggle"
                                :aria-expanded="supplementExpanded"
                                data-toggle="supplementary"
                                @click="supplementExpanded = !supplementExpanded"
                            >
                                <span>{{ $t('formUxSupplementary') }}</span>
                                <span class="toggle-caret" :class="{ expanded: supplementExpanded }">▾</span>
                            </button>
                        </div>
                        <input v-model="form.name" type="text" spellcheck="false" autocomplete="off" :placeholder="$t('createNamePlaceholder')">
                        <div v-if="supplementExpanded" class="supplement-panel" data-panel="supplementary">
                            <div class="form-grid two-cols">
                                <div class="form-field">
                                    <label class="field-label">{{ $t('tagsLabel') }}</label>
                                    <input v-model="form.tags" type="text" spellcheck="false" autocomplete="off" :placeholder="$t('createTagsPlaceholder')">
                                </div>
                                <div class="form-field">
                                    <label class="field-label">{{ $t('profileNotesLabel') }}</label>
                                    <textarea v-model="form.notes" rows="2" class="compact-textarea" :placeholder="$t('profileNotesPlaceholder')" spellcheck="false" autocomplete="off"></textarea>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="form-field" data-field="proxy-config">
                        <label class="field-label">{{ $t('formUxProxyConfig') }}</label>
                        <div class="segment-control">
                            <button
                                v-for="mode in proxyModes"
                                :key="mode.value"
                                type="button"
                                class="segment-button"
                                :class="{ active: proxyMode === mode.value }"
                                @click="proxyMode = mode.value"
                            >{{ $t(mode.labelKey) }}</button>
                        </div>

                        <div v-if="proxyMode === 'direct'" class="proxy-direct-note">{{ $t('proxyDirectHint') }}</div>

                        <div v-if="proxyMode === 'custom'" class="form-field">
                            <textarea v-model="customProxyText" rows="3" class="compact-textarea" spellcheck="false" autocomplete="off" :placeholder="$t('customProxyPlaceholder')"></textarea>
                            <p class="field-hint" data-batch-count="true">
                                {{ customProxyLines.length > 1
                                    ? translateWithParams('formUxBatchCountTemplate', { count: customProxyLines.length })
                                    : $t('batchHint') }}
                            </p>
                        </div>

                        <div v-if="proxyMode === 'existing'" class="form-field">
                            <SearchableSelect
                                v-model="selectedProxyNodeId"
                                :options="proxyNodeOptions"
                                :placeholder="$t('selectProxyNodePlaceholder')"
                                :search-placeholder="$t('selectProxyNodePlaceholder')"
                            />
                            <p v-if="!availableProxyNodes.length" class="field-hint">{{ $t('noProxyNodesHint') }}</p>
                        </div>

                        <div class="proxy-aux-row">
                            <div class="form-field" data-field="pre-proxy">
                                <label class="field-label">{{ $t('preProxySetting') }}</label>
                                <select v-model="form.preProxyOverride">
                                    <option value="default">{{ $t('optDefault') }}</option>
                                    <option value="on">{{ $t('optOn') }}</option>
                                    <option value="off">{{ $t('optOff') }}</option>
                                </select>
                            </div>
                            <div class="form-field proxy-test-field">
                                <label class="field-label">{{ $t('formUxProxyTestLabel') }}</label>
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
                            </div>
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

                        <div v-if="proxyMode !== 'direct'" class="form-field change-ip-field" data-field="change-ip-url">
                            <label class="field-label">{{ $t('ipRefreshChangeUrlLabel') }}</label>
                            <div class="change-ip-row">
                                <input v-model="changeIpUrl" type="text" spellcheck="false" autocomplete="off" :placeholder="$t('ipRefreshChangeUrlPlaceholder')">
                                <button
                                    type="button"
                                    class="outline proxy-test-button"
                                    data-action="refresh-proxy-ip"
                                    :disabled="ipRefreshState.refreshing || !String(changeIpUrl || '').trim()"
                                    @click="handleRefreshProxyIp"
                                >{{ ipRefreshState.refreshing ? $t('ipRefreshRefreshing') : $t('ipRefreshNow') }}</button>
                            </div>
                            <label class="change-ip-auto">
                                <input v-model="autoRefreshIpOnLaunch" type="checkbox">
                                <span>{{ $t('ipRefreshAutoOnLaunch') }}</span>
                            </label>
                            <p class="field-hint">{{ $t('ipRefreshChangeUrlHint') }}</p>
                            <p v-if="ipRefreshState.message" class="ip-refresh-result" :class="ipRefreshState.tone" data-ip-refresh-result="true">{{ ipRefreshState.message }}</p>
                        </div>
                    </div>

                    <div class="form-field" data-field="startup-urls">
                        <label class="field-label">{{ $t('startupUrlsLabel') }}</label>
                        <textarea v-model="startupUrlsText" rows="1" class="compact-textarea single-line-textarea" spellcheck="false" autocomplete="off" :placeholder="$t('startupUrlsPlaceholder')"></textarea>
                        <p class="field-hint">{{ $t('startupUrlsHint') }}</p>
                    </div>
                </section>

                <section class="form-group advanced-group" data-section="login-cookie">
                    <button
                        type="button"
                        class="group-toggle"
                        :aria-expanded="loginCookieExpanded"
                        data-toggle="login-cookie"
                        @click="loginCookieExpanded = !loginCookieExpanded"
                    >
                        <span class="group-title inline-title"><span class="group-index">2</span>{{ $t('formUxSectionLoginCookie') }}</span>
                        <span class="toggle-caret" :class="{ expanded: loginCookieExpanded }">▾</span>
                    </button>
                    <div v-if="loginCookieExpanded" class="advanced-body" data-panel="login-cookie">
                        <div class="form-field">
                            <label class="field-label">{{ $t('initialCookieLabel') }}</label>
                            <textarea v-model="initialCookieText" rows="3" class="cookie-textarea" spellcheck="false" autocomplete="off" :placeholder="$t('cookieInputPlaceholder')"></textarea>
                            <div class="cookie-toolbar">
                                <button type="button" class="outline" @click="openCookieFilePicker">{{ $t('cookiePickFile') }}</button>
                                <input ref="cookieFileInput" class="hidden-file-input" type="file" accept=".json,.txt,.cookies" @change="loadInitialCookieFile">
                                <span class="cookie-toolbar-hint">{{ $t('initialCookieHint') }}</span>
                            </div>
                        </div>
                        <div class="form-field" data-field="cookie-default-url">
                            <label class="field-label">{{ $t('cookieDefaultUrl') }}</label>
                            <input v-model="initialCookieDefaultUrl" type="text" spellcheck="false" autocomplete="off" :placeholder="$t('cookieDefaultUrlPlaceholder')">
                            <p class="field-hint">{{ $t('cookieDefaultUrlHint') }}</p>
                        </div>
                    </div>
                </section>

                <section class="form-group advanced-group" data-section="fingerprint-advanced">
                    <button
                        type="button"
                        class="group-toggle"
                        :aria-expanded="advancedExpanded"
                        data-toggle="fingerprint-advanced"
                        @click="advancedExpanded = !advancedExpanded"
                    >
                        <span class="group-title inline-title"><span class="group-index">3</span>{{ $t('formUxSectionFingerprint') }}</span>
                        <span class="group-toggle-right">
                            <span class="group-summary" data-fingerprint-summary="true">{{ fingerprintSummary }}</span>
                            <span class="toggle-caret" :class="{ expanded: advancedExpanded }">▾</span>
                        </span>
                    </button>
                    <div v-if="advancedExpanded" class="advanced-body" data-panel="fingerprint-advanced">
                        <div class="subgroup" data-subgroup="identity-region">
                            <div class="subgroup-title">{{ $t('formUxSubgroupIdentity') }}</div>
                            <div class="form-grid three-cols">
                                <div class="form-field" data-field="timezone">
                                    <label class="field-label">{{ $t('timezoneLabel') }}</label>
                                    <SearchableSelect v-model="form.timezone" :options="timezoneOptions" />
                                </div>
                                <div class="form-field" data-field="location">
                                    <label class="field-label">{{ $t('locationLabel') }}</label>
                                    <SearchableSelect v-model="citySelectValue" :options="cityOptions" />
                                </div>
                                <div class="form-field" data-field="language">
                                    <label class="field-label">{{ $t('languageLabel') }}</label>
                                    <SearchableSelect v-model="form.language" :options="languageOptions" />
                                </div>
                            </div>
                        </div>

                        <div class="subgroup" data-subgroup="display-kernel">
                            <div class="subgroup-title">{{ $t('formUxSubgroupDisplay') }}</div>
                            <div class="form-grid two-cols">
                                <div class="form-field" data-field="resolution">
                                    <label class="field-label">{{ $t('screenRes') }}</label>
                                    <div class="form-grid two-cols tight">
                                        <input v-model.number="form.resW" type="number" placeholder="W">
                                        <input v-model.number="form.resH" type="number" placeholder="H">
                                    </div>
                                </div>
                            </div>
                            <template v-if="showUaWebglModify">
                                <div class="form-field" data-field="browser-preset">
                                    <label class="field-label">{{ $t('browserVersionPresetLabel') }}</label>
                                    <select v-model="form.browserVersionPreset">
                                        <option v-for="opt in browserVersionPresetOptions" :key="opt.value" :value="opt.value">{{ getOptionLabel(opt) }}</option>
                                    </select>
                                </div>
                                <div class="form-field" data-field="webgl-profile">
                                    <label class="field-label">{{ $t('webglProfileLabel') }}</label>
                                    <select v-model="form.webglProfile">
                                        <option v-for="opt in webglProfileOptions" :key="opt.value" :value="opt.value">{{ getOptionLabel(opt) }}</option>
                                    </select>
                                </div>
                            </template>
                            <div v-if="customLaunchArgsEnabled" class="form-field" data-field="custom-args">
                                <label class="field-label" for="create-profile-launch-args">{{ $t('customArgsLabel') }}</label>
                                <textarea id="create-profile-launch-args" v-model="launchArgumentsText" rows="2" class="compact-textarea" placeholder="--start-maximized" spellcheck="false" autocomplete="off"></textarea>
                                <p class="field-hint">{{ $t('customArgsHint') }}</p>
                            </div>
                            <p class="field-hint">{{ $t('autoFingerprint') }}</p>
                        </div>
                    </div>
                </section>

                <section class="form-group advanced-group" data-section="account-vault">
                    <button
                        type="button"
                        class="group-toggle"
                        :aria-expanded="accountExpanded"
                        data-toggle="account-vault"
                        @click="accountExpanded = !accountExpanded"
                    >
                        <span class="group-title inline-title"><span class="group-index">4</span>{{ $t('accountVaultTitle') }}</span>
                        <span class="group-toggle-right">
                            <span class="group-summary">{{ accountSectionSummary }}</span>
                            <span class="toggle-caret" :class="{ expanded: accountExpanded }">▾</span>
                        </span>
                    </button>
                    <div v-if="accountExpanded" class="advanced-body" data-panel="account-vault">
                        <PlatformAccountFields :form="accountForm" />
                    </div>
                </section>
            </div>

            <div v-if="formNotice.text" class="form-notice" :class="formNotice.kind" role="alert">
                <span>{{ formNotice.text }}</span>
                <button v-if="formNotice.upgrade" type="button" class="outline notice-action" @click="openUpgradeFromNotice">{{ $t('upgradePlan') }}</button>
            </div>

            <div class="modal-footer">
                <button type="button" class="outline" @click="uiStore.closeAddModal">{{ $t('cancel') }}</button>
                <button v-if="!isBatchCreateMode" type="button" class="outline" :disabled="isSaving || rollbackBlocked" data-action="save-only" @click="handleSave({ launchAfterCreate: false })">{{ $t('onboardSaveOnly') }}</button>
                <button type="button" class="primary" :disabled="isSaving || rollbackBlocked" data-action="create-primary" @click="handleSave({ launchAfterCreate: !isBatchCreateMode })">{{ isSaving ? '...' : primaryCreateLabel }}</button>
            </div>
        </div>
    </div>
</template>

<script setup>
import { ref, reactive, computed, watch, nextTick } from 'vue';
import SearchableSelect from './SearchableSelect.vue';
import PlatformAccountFields from './PlatformAccountFields.vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';
import { useProxyStore } from '../store/useProxyStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { useAccountVaultStore } from '../store/useAccountVaultStore';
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
const accountVaultStore = useAccountVaultStore();

const isSaving = ref(false);
const rollbackBlocked = ref(false);
const profileSettings = ref({});
const showUaWebglModify = ref(false);
const customLaunchArgsEnabled = computed(() => !!profileSettings.value?.enableCustomArgs);
const advancedExpanded = ref(false);
const loginCookieExpanded = ref(false);
const supplementExpanded = ref(false);
const accountExpanded = ref(false);
const accountForm = reactive({
    platform: 'Custom',
    username: '',
    password: '',
    totpSecret: '',
    totpDigits: 6,
    totpPeriod: 30,
    totpAlgorithm: 'SHA1',
    totpIssuer: '',
    note: ''
});

const proxyModes = [
    { value: 'direct', labelKey: 'proxyModeDirect' },
    { value: 'custom', labelKey: 'proxyModeCustom' },
    { value: 'existing', labelKey: 'proxyModeExisting' }
];

const proxyMode = ref('direct');
const customProxyText = ref('');
const selectedProxyNodeId = ref('');
const changeIpUrl = ref('');
const autoRefreshIpOnLaunch = ref(false);
const ipRefreshState = ref({ refreshing: false, tone: '', message: '' });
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
    city: null,
    language: 'auto',
    preProxyOverride: 'default',
    resW: null,
    resH: null,
    geolocation: null,
    browserVersionPreset: 'none',
    webglProfile: 'none'
});

const CITY_AUTO_VALUE = 'auto';
const NO_OVERRIDE_VALUE = 'none';

const translate = (key) => (window.t ? window.t(key) : key);

function translateWithParams(key, params) {
    let text = String(translate(key));
    Object.entries(params || {}).forEach(([name, value]) => {
        text = text.split(`{${name}}`).join(String(value));
    });
    return text;
}

const timezoneOptions = computed(() => {
    const rawTimezones = window.TIMEZONES || [];
    const seenValues = new Set();
    const regionOptions = [];
    rawTimezones.forEach((timezone) => {
        if (typeof timezone !== 'string' || !timezone.includes('/') || seenValues.has(timezone)) return;
        seenValues.add(timezone);
        regionOptions.push({
            value: timezone,
            label: timezone,
            group: timezone.split('/')[0]
        });
    });
    const defaultGroup = translate('formUxGroupDefault');
    return [
        { value: 'Auto', labelKey: 'formUxDefaultAutoIp', group: defaultGroup },
        { value: NO_OVERRIDE_VALUE, labelKey: 'formUxDefaultNoChange', group: defaultGroup },
        ...regionOptions
    ];
});

const cityData = window.CITY_DATA || [];

const cityOptions = computed(() => {
    const defaultGroup = translate('formUxGroupDefault');
    const cityChoices = cityData.map((city) => ({
        value: city.name,
        label: city.name,
        group: city.name.split('/')[0],
        subtitle: `${city.lat}, ${city.lng}`
    }));
    return [
        { value: CITY_AUTO_VALUE, labelKey: 'formUxDefaultAutoIp', group: defaultGroup },
        { value: NO_OVERRIDE_VALUE, labelKey: 'formUxDefaultNoChange', group: defaultGroup },
        ...cityChoices
    ];
});

const citySelectValue = computed({
    get() {
        if (form.city === NO_OVERRIDE_VALUE) return NO_OVERRIDE_VALUE;
        if (!form.city) return CITY_AUTO_VALUE;
        return form.city;
    },
    set(value) {
        if (value === CITY_AUTO_VALUE) {
            form.city = null;
            form.geolocation = null;
            return;
        }
        if (value === NO_OVERRIDE_VALUE) {
            form.city = NO_OVERRIDE_VALUE;
            form.geolocation = null;
            return;
        }
        const matchedCity = cityData.find((city) => city.name === value);
        form.city = value;
        form.geolocation = matchedCity
            ? { latitude: matchedCity.lat, longitude: matchedCity.lng, accuracy: 100 }
            : form.geolocation;
    }
});

const languageOptions = computed(() => {
    const rawLanguages = window.LANGUAGE_DATA || [];
    if (!rawLanguages.length) {
        return [
            { value: 'auto', labelKey: 'formUxDefaultAutoIp' },
            { value: NO_OVERRIDE_VALUE, labelKey: 'formUxDefaultNoChange' },
            { value: 'en-US', label: 'English (US)', subtitle: 'en-US' }
        ];
    }
    return rawLanguages.map((language) => {
        if (language.code === 'auto') return { value: 'auto', labelKey: 'formUxDefaultAutoIp' };
        if (language.code === NO_OVERRIDE_VALUE) return { value: NO_OVERRIDE_VALUE, labelKey: 'formUxDefaultNoChange' };
        return { value: language.code, label: language.name, subtitle: language.code };
    });
});

const optionLabel = (options, targetValue) => {
    const matchedOption = options.find((option) => String(option.value) === String(targetValue));
    if (!matchedOption) return String(targetValue === null || targetValue === undefined ? '' : targetValue);
    if (matchedOption.labelKey) {
        const translatedLabel = translate(matchedOption.labelKey);
        if (translatedLabel && translatedLabel !== matchedOption.labelKey) return String(translatedLabel);
    }
    if (matchedOption.label !== undefined && matchedOption.label !== null) return String(matchedOption.label);
    return String(matchedOption.value);
};

const fingerprintSummary = computed(() => {
    const timezoneAuto = !form.timezone || form.timezone === 'Auto';
    const cityAuto = citySelectValue.value === CITY_AUTO_VALUE;
    const languageAuto = !form.language || form.language === 'auto';
    if (timezoneAuto && cityAuto && languageAuto) return translate('formUxSummaryAuto');
    const summaryParts = [optionLabel(timezoneOptions.value, timezoneAuto ? 'Auto' : form.timezone)];
    if (!cityAuto) summaryParts.push(optionLabel(cityOptions.value, citySelectValue.value));
    summaryParts.push(optionLabel(languageOptions.value, form.language || 'auto'));
    return summaryParts.join(' · ');
});

const customProxyLines = computed(() => String(customProxyText.value || '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean));

const availableProxyNodes = computed(() => (proxyStore.settings.preProxies || [])
    .filter(node => node && node.id && String(node.url || '').trim()));

const proxyNodeOptions = computed(() => availableProxyNodes.value.map((node) => ({
    value: node.id,
    label: node.remark || node.url,
    subtitle: node.remark ? node.url : ''
})));

const hasAccountEntry = computed(() => Boolean(
    String(accountForm.username || '').trim() ||
    String(accountForm.password || '') ||
    String(accountForm.totpSecret || '').trim()
));

const accountSectionSummary = computed(() => {
    if (!hasAccountEntry.value) return translate('accountVaultTagAccount');
    if (String(accountForm.totpSecret || '').trim()) return translate('accountVaultTagTotp');
    return accountForm.username ? String(accountForm.username).slice(0, 24) : translate('accountVaultTagAccount');
});

const batchCount = computed(() => proxyMode.value === 'custom' ? customProxyLines.value.length : 1);
const isBatchCreateMode = computed(() => proxyMode.value === 'custom' && customProxyLines.value.length > 1);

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

watch(() => uiStore.addModalVisible, async (visible) => {
    if (!visible) return;
    Object.assign(form, {
        name: '',
        tags: '',
        notes: '',
        timezone: 'Auto',
        city: null,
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
    changeIpUrl.value = '';
    autoRefreshIpOnLaunch.value = false;
    ipRefreshState.value = { refreshing: false, tone: '', message: '' };
    startupUrlsText.value = '';
    initialCookieText.value = '';
    initialCookieDefaultUrl.value = '';
    launchArgumentsText.value = '';
    advancedExpanded.value = false;
    loginCookieExpanded.value = false;
    supplementExpanded.value = false;
    accountExpanded.value = false;
    rollbackBlocked.value = false;
    Object.assign(accountForm, {
        platform: 'Custom',
        username: '',
        password: '',
        totpSecret: '',
        totpDigits: 6,
        totpPeriod: 30,
        totpAlgorithm: 'SHA1',
        totpIssuer: '',
        note: ''
    });
    recommendedUpgradeOfferId.value = '';
    proxyTestState.value = { testing: false, tone: '', summary: '', lines: [] };
    showNotice('', '');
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
    const usesProxy = proxyMode.value !== 'direct';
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
        webglProfile: form.webglProfile,
        changeIpUrl: usesProxy ? String(changeIpUrl.value || '').trim() : '',
        autoRefreshIpOnLaunch: usesProxy && Boolean(autoRefreshIpOnLaunch.value)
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

function describeIpRefreshFailure(result) {
    const code = String(result?.reasonCode || '');
    const keyMap = {
        invalid_url: 'ipRefreshReasonInvalidUrl',
        invalid_protocol: 'ipRefreshReasonInvalidUrl',
        missing_hostname: 'ipRefreshReasonInvalidUrl',
        url_too_long: 'ipRefreshReasonTooLong',
        blocked_address: 'ipRefreshReasonBlocked',
        dns_failed: 'ipRefreshReasonDns',
        timeout: 'ipRefreshReasonTimeout',
        http_status: 'ipRefreshReasonHttpStatus',
        redirect_blocked: 'ipRefreshReasonRedirect',
        network_error: 'ipRefreshReasonNetwork',
        fetch_unavailable: 'ipRefreshReasonNetwork'
    };
    const key = keyMap[code] || 'ipRefreshReasonUnknown';
    if (key === 'ipRefreshReasonHttpStatus') {
        return translateWithParams(key, { status: Number(result?.status) || 0 });
    }
    return translate(key);
}

async function handleRefreshProxyIp() {
    const url = String(changeIpUrl.value || '').trim();
    if (!url) {
        ipRefreshState.value = { refreshing: false, tone: 'error', message: translate('ipRefreshUrlRequired') };
        return;
    }
    if (ipRefreshState.value.refreshing) return;
    ipRefreshState.value = { refreshing: true, tone: 'info', message: translate('ipRefreshRefreshing') };
    try {
        const refreshFn = window.electronAPI?.refreshProxyIp;
        if (typeof refreshFn !== 'function') throw new Error('unavailable');
        const result = await refreshFn(url);
        if (result?.ok) {
            ipRefreshState.value = {
                refreshing: false,
                tone: 'success',
                message: translateWithParams('ipRefreshSuccess', { status: Number(result.status) || 0, host: result.host || '' })
            };
            return;
        }
        ipRefreshState.value = {
            refreshing: false,
            tone: 'error',
            message: translateWithParams('ipRefreshFailed', { reason: describeIpRefreshFailure(result) })
        };
    } catch {
        ipRefreshState.value = {
            refreshing: false,
            tone: 'error',
            message: translateWithParams('ipRefreshFailed', { reason: translate('ipRefreshReasonUnknown') })
        };
    }
}

async function launchCreatedProfile(profileOrId, launchOptions = {}) {
    const profileId = String(typeof profileOrId === 'object' ? profileOrId?.id : profileOrId || '').trim();
    if (!profileId) return false;
    const targetProfile = profileStore.profiles.find(item => item.id === profileId)
        || (typeof profileOrId === 'object' ? profileOrId : null);
    const result = await profileStore.launchProfile(targetProfile || profileId, launchOptions);
    if (result?.success) return true;
    const ipGuardResult = resolveIpGuardError(result?.message);
    if (promptIpGuard(uiStore, ipGuardResult, () => launchCreatedProfile(targetProfile || profileId, { allowIpDrift: true }))) return false;
    const guardResult = resolveCloudGuardError(result?.message);
    if (guardResult?.code === 'PROFILE_LIMIT_EXCEEDED') {
        const quotaPrompt = resolveQuotaPrompt(buildQuotaPromptContext(1));
        recommendedUpgradeOfferId.value = quotaPrompt.recommendedOffer?.id || '';
        cloudAuthStore.requestAccountModalTab('upgrade', recommendedUpgradeOfferId.value);
        promptCloudGuard(uiStore, guardResult, { message: quotaPrompt.summaryText || guardResult.message });
        return false;
    }
    if (promptCloudGuard(uiStore, guardResult)) return false;
    uiStore.openSingleLaunchFailure(targetProfile || profileId, {
        rawMessage: result?.message || '',
        diagnostic: result?.diagnostic || null
    });
    return false;
}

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
    if (isSaving.value || rollbackBlocked.value) return;
    if (!assertQuotaAllows(proxyStrings.length)) return;

    isSaving.value = true;
    try {
        const tags = plainTags(form.tags);
        const browserPreset = parseBrowserVersionPreset(form.browserVersionPreset);
        const createdProfiles = [];
        let firstCreatedProfile = null;
        let createdCount = 0;

        const rollbackCreatedProfiles = async () => {
            const failedIds = [];
            const rollbackOne = async (targetId, useFirstRef) => {
                try {
                    const deleteResult = useFirstRef
                        ? await profileService.deleteProfile(firstCreatedProfile.id, { permanent: true })
                        : await profileService.deleteProfile(targetId, { permanent: true });
                    if (!deleteResult || deleteResult.success !== true) {
                        failedIds.push(targetId);
                    }
                } catch {
                    failedIds.push(targetId);
                }
            };
            if (firstCreatedProfile?.id) {
                await rollbackOne(firstCreatedProfile.id, true);
            }
            for (const created of createdProfiles) {
                if (!created?.id || created.id === firstCreatedProfile?.id) continue;
                await rollbackOne(created.id, false);
            }
            await profileStore.loadProfiles().catch(() => {});
            return { ok: failedIds.length === 0, failedIds };
        };

        for (const [index, proxyStr] of proxyStrings.entries()) {
            const name = buildProfileName(index, proxyStrings.length, proxyStr);
            const payload = buildCreateProfilePayload({ name, proxyStr, tags, browserPreset, startupUrls: startupResult.urls });
            const createdProfile = await profileService.saveProfile(JSON.parse(JSON.stringify(payload)));
            createdProfiles.push(createdProfile);
            if (!firstCreatedProfile) firstCreatedProfile = createdProfile;
            createdCount += 1;
        }

        if (hasAccountEntry.value && firstCreatedProfile?.id) {
            try {
                await accountVaultStore.saveAccount(firstCreatedProfile.id, {
                    platform: accountForm.platform,
                    username: accountForm.username,
                    password: accountForm.password,
                    totpSecret: accountForm.totpSecret,
                    totpDigits: accountForm.totpDigits,
                    totpPeriod: accountForm.totpPeriod,
                    totpAlgorithm: accountForm.totpAlgorithm,
                    totpIssuer: accountForm.totpIssuer,
                    note: accountForm.note
                });
            } catch (accountError) {
                const rollback = await rollbackCreatedProfiles();
                if (!rollback.ok) {
                    rollbackBlocked.value = true;
                    const alertMessage = translateWithParams('createRollbackFailed', { reason: accountError?.message || String(accountError) });
                    showNotice('error', alertMessage);
                    uiStore.showAlert({ message: alertMessage, kind: 'error' });
                    return;
                }
                throw accountError;
            }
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
                const rollback = await rollbackCreatedProfiles();
                if (!rollback.ok) {
                    rollbackBlocked.value = true;
                    const alertMessage = translateWithParams('createRollbackFailed', { reason: cookieError?.message || String(cookieError) });
                    showNotice('error', alertMessage);
                    uiStore.showAlert({ message: alertMessage, kind: 'error' });
                    return;
                }
                throw cookieError;
            }
        }

        await profileStore.loadProfiles();
        uiStore.closeAddModal();
        const insecureWarning = getUnsupportedXrayInsecureWarning(proxyStrings.filter(Boolean));
        if (launchAfterCreate && createdCount === 1 && firstCreatedProfile?.id) {
            const launched = await launchCreatedProfile(firstCreatedProfile);
            if (launched && insecureWarning) uiStore.showAlert(insecureWarning);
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

.form-grid.three-cols {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
}

.form-grid.two-cols.tight {
    gap: 5px;
}

.form-field {
    margin-bottom: 4px;
}

.field-label-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
}

.field-label {
    display: block;
    margin-bottom: 5px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-secondary);
}

.supplement-toggle {
    height: 22px;
    margin-bottom: 5px;
    padding: 0 8px;
    gap: 4px;
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 10.5px;
}

.supplement-toggle:hover:not(:disabled) {
    color: var(--accent);
    background: var(--accent-soft);
}

.supplement-panel {
    margin-top: 2px;
    padding: 10px 10px 2px;
    border-radius: var(--radius-control);
    background: var(--surface-hover);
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

.single-line-textarea {
    min-height: 32px;
    height: 32px;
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

.proxy-aux-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    align-items: end;
    margin-top: 2px;
}

.proxy-test-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 30px;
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

.change-ip-field {
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--border);
}

.change-ip-row {
    display: flex;
    align-items: center;
    gap: 8px;
}

.change-ip-row input {
    flex: 1;
    min-width: 0;
}

.change-ip-row .proxy-test-button {
    flex-shrink: 0;
}

.change-ip-auto {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin: 2px 0 6px;
    font-size: 11px;
    color: var(--text-secondary);
}

.change-ip-auto input[type="checkbox"] {
    width: auto;
    margin: 0;
}

.ip-refresh-result {
    margin: 4px 0 0;
    padding: 7px 9px;
    border-radius: var(--radius-control);
    border: 1px solid var(--border);
    background: var(--surface-hover);
    font-size: 10.5px;
    line-height: 1.5;
    color: var(--text-secondary);
    word-break: break-word;
}

.ip-refresh-result.success {
    border-color: #B7EBC1;
    background: var(--success-soft);
    color: #00701F;
}

.ip-refresh-result.error {
    border-color: #FBC9C2;
    background: var(--danger-soft);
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

.group-toggle-right {
    display: inline-flex;
    align-items: center;
    gap: 10px;
}

.group-summary {
    max-width: 320px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 10.5px;
    font-weight: 500;
    color: var(--text-muted);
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

.subgroup {
    padding: 10px 0;
}

.subgroup + .subgroup {
    border-top: 1px solid var(--border);
}

.subgroup-title {
    margin-bottom: 8px;
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--text-muted);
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
