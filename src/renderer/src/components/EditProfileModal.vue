<template>
    <div v-show="uiStore.editModalVisible" class="modal-overlay" @mousedown.self="uiStore.closeEditModal">
        <div class="modal-content edit-profile-modal">
            <div class="modal-header">
                <span>{{ $t('formUxEditTitle') }}</span>
                <button class="edit-close" :aria-label="$t('cancel')" @click="uiStore.closeEditModal">✕</button>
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
                        <input v-model="form.name" type="text" spellcheck="false" autocomplete="off">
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
                            <textarea v-model="customProxyText" rows="2" class="compact-textarea" spellcheck="false" autocomplete="off" :placeholder="$t('customProxyPlaceholder')"></textarea>
                            <p v-if="customProxyLines.length > 1" class="field-hint">{{ $t('formUxEditSingleProxyHint') }}</p>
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

                        <p v-if="proxyMode === 'managed'" class="field-hint">{{ shopTranslate(uiStore.lang, 'managed') }}</p>
                        <ResidentialBinding v-if="uiStore.editModalVisible && editingProfile && shopAccount.isLoggedIn"
                            :key="shopAccount.state.user?.id" :profile-id="editingProfile.id" :invoke="ipcService.invoke"
                            :profiles="profileStore.profiles.map(({ id, name }) => ({ id, name }))"
                            :locale="uiStore.lang === 'en' ? 'en' : 'zh'"
                            @bound="uiStore.closeEditModal(); profileStore.loadProfiles()" />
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
                                        :disabled="proxyTestState.testing || proxyMode === 'direct' || proxyMode === 'managed'"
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

                        <div v-if="proxyMode !== 'direct' && proxyMode !== 'managed'" class="form-field change-ip-field" data-field="change-ip-url">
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
                        <div class="cookie-status-row">
                            <span class="cookie-count-chip" :class="editingCookieCount > 0 ? 'ready' : 'empty'">
                                {{ editingCookieCount > 0 ? `${$t('cookieReady')} · ${editingCookieCount}${$t('cookieUnit')}` : $t('cookieNone') }}
                            </span>
                            <span class="cookie-status-hint">{{ $t('cookieManageHint') }}</span>
                        </div>
                        <div class="cookie-action-grid">
                            <button type="button" class="outline" @click="openCookieImport">{{ $t('cookieManageImport') }}</button>
                            <button type="button" class="outline" @click="handleExportCookies('json')">{{ $t('menuExportCookieJson') }}</button>
                            <button type="button" class="outline" @click="handleExportCookies('netscape')">{{ $t('menuExportCookieNetscape') }}</button>
                            <button type="button" class="outline danger" @click="clearConfirmVisible = true">{{ $t('menuClearCookies') }}</button>
                        </div>
                        <div v-if="clearConfirmVisible" class="inline-confirm">
                            <span>{{ $t('cookieClearConfirm') }}</span>
                            <button type="button" class="outline" @click="clearConfirmVisible = false">{{ $t('cookieClearCancelAction') }}</button>
                            <button type="button" class="danger" @click="handleClearCookies">{{ $t('cookieClearConfirmAction') }}</button>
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
                            <div v-if="settings.enableRemoteDebugging" class="form-field" data-field="debug-port">
                                <label class="field-label">{{ $t('remoteDebugPortLabel') }}</label>
                                <input v-model.number="form.debugPort" type="number" :placeholder="$t('remoteDebugPortPlaceholder')">
                                <p class="field-hint">{{ $t('remoteDebugPortHint') }}</p>
                            </div>
                            <div v-if="settings.enableCustomArgs" class="form-field" data-field="custom-args">
                                <label class="field-label">{{ $t('customArgsLabel') }}</label>
                                <textarea v-model="form.customArgs" rows="2" class="compact-textarea" placeholder="--start-maximized" spellcheck="false" autocomplete="off"></textarea>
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

            <div v-if="formNotice.text" class="form-notice" :class="formNotice.kind" role="alert">{{ formNotice.text }}</div>

            <div class="modal-footer">
                <button type="button" class="outline" @click="uiStore.closeEditModal">{{ $t('cancel') }}</button>
                <button type="button" class="primary" :disabled="isSaving" @click="handleSave">{{ isSaving ? '...' : $t('save') }}</button>
            </div>
        </div>
    </div>
</template>

<script setup>
import { translateWithParams } from '../utils/translateWithParams';
import { ref, reactive, computed, watch, nextTick } from 'vue';
import ResidentialBinding from './residential/ResidentialBinding.vue';
import { translate as shopTranslate } from './residential/messages.mjs';
import { ipcService } from '../services/ipc.service';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import SearchableSelect from './SearchableSelect.vue';
import PlatformAccountFields from './PlatformAccountFields.vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';
import { useProxyStore } from '../store/useProxyStore';
import { useAccountVaultStore } from '../store/useAccountVaultStore';
import { profileService } from '../services/profile.service';
import { proxyService } from '../services/proxy.service';
import { getUnsupportedXrayInsecureWarning } from '../utils/helpers';
import { getBrowserVersionPresetOptions, getWebglProfileOptions, kernelMajorVersion, getOptionLabel } from '../utils/fingerprintOptions';

const browserVersionPresetOptions = computed(() => getBrowserVersionPresetOptions());
const webglProfileOptions = computed(() => getWebglProfileOptions());

const shopAccount = useCloudAuthStore();
const uiStore = useUIStore();
const profileStore = useProfileStore();
const proxyStore = useProxyStore();
const accountVaultStore = useAccountVaultStore();

const settings = ref({});
const showUaWebglModify = ref(false);
const advancedExpanded = ref(false);
const loginCookieExpanded = ref(false);
const supplementExpanded = ref(false);
const accountExpanded = ref(false);
const accountLoaded = ref(false);
const clearConfirmVisible = ref(false);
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
const isSaving = ref(false);
const startupUrlsText = ref('');
const customProxyText = ref('');
const selectedProxyNodeId = ref('');
const changeIpUrl = ref('');
const autoRefreshIpOnLaunch = ref(false);
const ipRefreshState = ref({ refreshing: false, tone: '', message: '' });
const proxyMode = ref('direct');
const modalBody = ref(null);
const formNotice = ref({ kind: '', text: '' });
const proxyTestState = ref({ testing: false, tone: '', summary: '', lines: [] });

const proxyModes = [
    { value: 'direct', labelKey: 'proxyModeDirect' },
    { value: 'custom', labelKey: 'proxyModeCustom' },
    { value: 'existing', labelKey: 'proxyModeExisting' }
];

const form = reactive({
    name: '',
    tags: '',
    notes: '',
    timezone: 'Auto',
    city: null,
    language: 'auto',
    preProxyOverride: 'default',
    resW: 1920,
    resH: 1080,
    geolocation: null,
    debugPort: null,
    customArgs: '',
    browserVersionPreset: 'none',
    webglProfile: 'none'
});

const CITY_AUTO_VALUE = 'auto';
const NO_OVERRIDE_VALUE = 'none';

const translate = (key) => (window.t ? window.t(key) : key);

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

const availableProxyNodes = computed(() => (proxyStore.settings.preProxies || [])
    .filter(node => node && node.id && String(node.url || '').trim()));

const proxyNodeOptions = computed(() => availableProxyNodes.value.map((node) => ({
    value: node.id,
    label: node.remark || node.url,
    subtitle: node.remark ? node.url : ''
})));

const customProxyLines = computed(() => String(customProxyText.value || '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean));

const editingProfile = computed(() => profileStore.profiles.find(profile => profile.id === uiStore.currentEditId) || null);
const editingCookieCount = computed(() => Math.max(0, Number(editingProfile.value?.cookieCount) || 0));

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

function showNotice(kind, text) {
    formNotice.value = { kind, text };
}

function parseBrowserVersionPreset(preset) {
    if (!preset || preset === 'none') return { uaMode: 'none', browserType: 'auto', browserMajorVersion: 'auto' };
    if (preset === 'auto') return { uaMode: 'spoof', browserType: 'auto', browserMajorVersion: 'auto' };
    const [, majorRaw] = String(preset).split(':');
    const major = Number(majorRaw);
    if (!Number.isFinite(major)) return { uaMode: 'none', browserType: 'auto', browserMajorVersion: 'auto' };
    return { uaMode: 'spoof', browserType: 'chrome', browserMajorVersion: major };
}

function toBrowserVersionPreset(uaMode, browserType, browserMajorVersion) {
    if (uaMode === 'none') return 'none';
    const type = browserType === 'chrome' || browserType === 'edge' ? 'chrome' : 'auto';
    if (type === 'auto') return 'auto';
    const requestedMajor = Number(browserMajorVersion);
    const major = Number.isFinite(requestedMajor) ? requestedMajor : kernelMajorVersion.value;
    const options = getBrowserVersionPresetOptions();
    const preset = `chrome:${major}`;
    if (options.some(option => option.value === preset)) return preset;
    const kernelPreset = `chrome:${kernelMajorVersion.value}`;
    return options.some(option => option.value === kernelPreset) ? kernelPreset : 'auto';
}

function resolveProxyMode(profile) {
    const rawProxy = String(profile?.proxyStr || '').trim();
    if (rawProxy.startsWith('managed://')) return { mode: 'managed', customText: '', nodeId: '' };
    if (!rawProxy) return { mode: 'direct', customText: '', nodeId: '' };
    const matchedNode = availableProxyNodes.value.find(node => String(node.url).trim() === rawProxy);
    if (matchedNode) return { mode: 'existing', customText: '', nodeId: matchedNode.id };
    return { mode: 'custom', customText: rawProxy.split('\n')[0].trim(), nodeId: '' };
}

watch(() => uiStore.editModalVisible, async (visible) => {
    if (!visible || !uiStore.currentEditId) return;
    await proxyStore.loadSettings();
    const profile = profileStore.profiles.find(item => item.id === uiStore.currentEditId);
    if (!profile) return;

    settings.value = await window.electronAPI.getSettings().catch(() => ({}));
    showUaWebglModify.value = !!settings.value?.enableUaWebglModify;
    const fingerprint = profile.fingerprint || {};

    form.name = profile.name;
    form.tags = (profile.tags || []).join(', ');
    form.notes = profile.notes || profile.note || profile.profileNotes || '';
    form.preProxyOverride = profile.preProxyOverride || 'default';
    form.resW = fingerprint.screen?.width || 1920;
    form.resH = fingerprint.screen?.height || 1080;
    form.debugPort = profile.debugPort || null;
    form.customArgs = profile.customArgs || '';
    form.browserVersionPreset = toBrowserVersionPreset(fingerprint.uaMode, fingerprint.browserType, fingerprint.browserMajorVersion);
    const storedWebglProfile = fingerprint.webglProfile || fingerprint.webgl?.profileId || 'none';
    form.webglProfile = webglProfileOptions.value.some(option => option.value === storedWebglProfile) ? storedWebglProfile : 'auto';

    const rawTimezone = String(fingerprint.timezone || 'Auto');
    form.timezone = rawTimezone === NO_OVERRIDE_VALUE || rawTimezone === 'Auto' || rawTimezone.includes('/') ? rawTimezone : 'Auto';
    const rawCity = fingerprint.city || null;
    form.city = rawCity === NO_OVERRIDE_VALUE ? NO_OVERRIDE_VALUE : (rawCity && cityData.some(city => city.name === rawCity) ? rawCity : null);
    form.geolocation = fingerprint.geolocation || null;
    form.language = fingerprint.language || 'auto';

    startupUrlsText.value = (profile.startupUrls || []).join('\n');
    changeIpUrl.value = String(profile.changeIpUrl || '');
    autoRefreshIpOnLaunch.value = profile.autoRefreshIpOnLaunch === true;
    ipRefreshState.value = { refreshing: false, tone: '', message: '' };
    const resolvedProxy = resolveProxyMode(profile);
    proxyMode.value = resolvedProxy.mode;
    customProxyText.value = resolvedProxy.customText;
    selectedProxyNodeId.value = resolvedProxy.nodeId;
    advancedExpanded.value = false;
    loginCookieExpanded.value = false;
    supplementExpanded.value = false;
    accountExpanded.value = false;
    clearConfirmVisible.value = false;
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
    accountLoaded.value = false;
    try {
        const details = await accountVaultStore.loadDetails(uiStore.currentEditId);
        if (details) {
            Object.assign(accountForm, {
                platform: details.platform || 'Custom',
                username: details.username || '',
                password: details.password || '',
                totpSecret: details.totpSecret || '',
                totpDigits: Number(details.totpDigits) || 6,
                totpPeriod: Number(details.totpPeriod) || 30,
                totpAlgorithm: details.totpAlgorithm || 'SHA1',
                totpIssuer: details.totpIssuer || '',
                note: details.note || ''
            });
        }
        accountLoaded.value = true;
    } catch {
        accountLoaded.value = false;
    }
    proxyTestState.value = { testing: false, tone: '', summary: '', lines: [] };
    showNotice('', '');
    await nextTick();
    if (modalBody.value) modalBody.value.scrollTop = 0;
});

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

function resolveProxyString() {
    if (proxyMode.value === 'managed') return editingProfile.value?.proxyStr;
    if (proxyMode.value === 'direct') return '';
    if (proxyMode.value === 'existing') {
        const selectedNode = availableProxyNodes.value.find(node => node.id === selectedProxyNodeId.value);
        return String(selectedNode?.url || '').trim();
    }
    return customProxyLines.value[0] || '';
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

function openCookieImport() {
    const snapshot = editingProfile.value ? JSON.parse(JSON.stringify(editingProfile.value)) : null;
    if (snapshot) uiStore.openCookieImportModal(snapshot);
}

function downloadCookieContent(profileId, format, content) {
    const blobUrl = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = `${profileId}-cookies.${format === 'netscape' ? 'txt' : 'json'}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(blobUrl);
}

async function handleExportCookies(format) {
    showNotice('', '');
    const profileId = String(uiStore.currentEditId || '');
    if (!profileId) return;
    try {
        const result = await profileService.exportCookies(profileId, format);
        downloadCookieContent(profileId, format, result.content);
        showNotice('success', `${translate('cookieExportSuccess')} ${result.cookieCount ?? 0}`);
    } catch (error) {
        showNotice('error', `${translate('cookieExportFailed')} ${error.message || error}`);
    }
}

async function handleClearCookies() {
    showNotice('', '');
    const profileId = String(uiStore.currentEditId || '');
    if (!profileId) return;
    try {
        await profileService.clearCookies(profileId);
        await profileStore.loadProfiles();
        clearConfirmVisible.value = false;
        showNotice('success', translate('cookieClearSuccess'));
    } catch (error) {
        showNotice('error', `${translate('cookieClearFailed')} ${error.message || error}`);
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

async function handleSave() {
    showNotice('', '');
    const startupResult = parseStartupUrls();
    if (startupResult.invalid.length) {
        showNotice('error', `${translate('startupUrlsInvalid')} ${startupResult.invalid[0]}`);
        return;
    }

    const proxyStr = resolveProxyString();
    if (proxyMode.value === 'custom' && !proxyStr) {
        showNotice('error', translate('customProxyRequired'));
        return;
    }
    if (proxyMode.value === 'existing' && !proxyStr) {
        showNotice('error', translate('selectProxyNodeRequired'));
        return;
    }

    isSaving.value = true;
    try {
        const profile = profileStore.profiles.find(item => item.id === uiStore.currentEditId);
        if (!profile) return;
        const browserPreset = parseBrowserVersionPreset(form.browserVersionPreset);
        const insecureWarning = getUnsupportedXrayInsecureWarning(proxyStr ? [proxyStr] : []);

        const updated = {
            ...profile,
            name: form.name,
            proxyStr,
            startupUrls: startupResult.urls,
            changeIpUrl: proxyMode.value === 'direct' ? '' : String(changeIpUrl.value || '').trim(),
            autoRefreshIpOnLaunch: proxyMode.value !== 'direct' && Boolean(autoRefreshIpOnLaunch.value),
            tags: String(form.tags || '').split(/[,，]/).map(item => item.trim()).filter(Boolean),
            notes: form.notes,
            preProxyOverride: form.preProxyOverride,
            uaMode: browserPreset.uaMode,
            browserType: browserPreset.browserType,
            browserMajorVersion: browserPreset.browserMajorVersion,
            webglProfile: form.webglProfile,
            fingerprint: {
                ...(profile.fingerprint || {}),
                screen: { width: form.resW, height: form.resH },
                window: { width: form.resW, height: form.resH },
                timezone: form.timezone,
                city: form.city,
                geolocation: form.geolocation,
                language: form.language,
                uaMode: browserPreset.uaMode,
                browserType: browserPreset.browserType,
                browserMajorVersion: browserPreset.browserMajorVersion,
                webglProfile: form.webglProfile
            },
            debugPort: form.debugPort,
            customArgs: form.customArgs
        };

        await profileStore.updateProfile(JSON.parse(JSON.stringify(updated)));
        if (accountLoaded.value || hasAccountEntry.value) {
            await accountVaultStore.saveAccount(profile.id, {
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
        }
        uiStore.closeEditModal();
        if (insecureWarning) uiStore.showAlert(insecureWarning);
    } catch (error) {
        showNotice('error', `${translate('editSaveFailed')} ${error.message || error}`);
    } finally {
        isSaving.value = false;
    }
}
</script>

<style scoped>
.edit-profile-modal {
    width: 680px;
}

.edit-close {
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

.cookie-status-row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 10px;
}

.cookie-count-chip {
    padding: 3px 8px;
    border-radius: 10px;
    font-size: 11px;
    font-weight: 500;
}

.cookie-count-chip.ready {
    color: #00872B;
    background: var(--success-soft);
}

.cookie-count-chip.empty {
    color: var(--text-muted);
    background: var(--tag-bg);
}

.cookie-status-hint {
    font-size: 10px;
    color: var(--text-muted);
}

.cookie-action-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
}

.cookie-action-grid button {
    width: 100%;
    font-size: 11px;
}

.inline-confirm {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 10px;
    padding: 9px 10px;
    border-radius: var(--radius-control);
    background: var(--warning-soft);
    color: #8A4B00;
    font-size: 11px;
}

.inline-confirm span {
    flex: 1;
}

.inline-confirm button {
    height: 24px;
    padding: 0 9px;
    font-size: 11px;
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
</style>
