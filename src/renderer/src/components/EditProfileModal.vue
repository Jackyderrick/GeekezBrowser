<template>
    <div v-show="uiStore.editModalVisible" class="modal-overlay" @mousedown.self="uiStore.closeEditModal">
        <div class="modal-content edit-profile-modal">
            <div class="modal-header">
                <span>{{ $t('editFingerprint') }}</span>
                <button class="edit-close" :aria-label="$t('cancel')" @click="uiStore.closeEditModal">✕</button>
            </div>

            <div class="modal-body" ref="modalBody">
                <section class="form-group">
                    <div class="group-title"><span class="group-index">1</span>{{ $t('editGroupBasic') }}</div>
                    <div class="form-grid two-cols">
                        <div class="form-field">
                            <label class="field-label">{{ $t('profileName') }}</label>
                            <input v-model="form.name" type="text" spellcheck="false" autocomplete="off">
                        </div>
                        <div class="form-field">
                            <label class="field-label">{{ $t('tagsLabel') }}</label>
                            <input v-model="form.tags" type="text" spellcheck="false" autocomplete="off">
                        </div>
                    </div>
                    <div class="form-field">
                        <label class="field-label">{{ $t('profileNotesLabel') }}</label>
                        <textarea v-model="form.notes" rows="2" class="compact-textarea" :placeholder="$t('profileNotesPlaceholder')" spellcheck="false" autocomplete="off"></textarea>
                    </div>
                </section>

                <section class="form-group">
                    <div class="group-title"><span class="group-index">2</span>{{ $t('editGroupLogin') }}</div>
                    <div class="form-field">
                        <label class="field-label">{{ $t('startupUrlsLabel') }}</label>
                        <textarea v-model="startupUrlsText" rows="2" class="compact-textarea" spellcheck="false" autocomplete="off" :placeholder="$t('startupUrlsPlaceholder')"></textarea>
                        <p class="field-hint">{{ $t('startupUrlsHint') }}</p>
                    </div>
                </section>

                <section class="form-group">
                    <div class="group-title"><span class="group-index">3</span>{{ $t('editGroupProxy') }}</div>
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
                        <input v-model="customProxyText" type="text" spellcheck="false" autocomplete="off" :placeholder="$t('customProxyPlaceholder')">
                    </div>
                    <div v-if="proxyMode === 'existing'" class="form-field">
                        <select v-model="selectedProxyNodeId">
                            <option value="">{{ $t('selectProxyNodePlaceholder') }}</option>
                            <option v-for="node in availableProxyNodes" :key="node.id" :value="node.id">{{ node.remark || node.url }}</option>
                        </select>
                        <p v-if="!availableProxyNodes.length" class="field-hint">{{ $t('noProxyNodesHint') }}</p>
                    </div>
                </section>

                <section class="form-group">
                    <div class="group-title"><span class="group-index">4</span>{{ $t('editGroupCookies') }}</div>
                    <div class="cookie-status-row">
                        <span class="cookie-count-chip" :class="editingCookieCount > 0 ? 'ready' : 'empty'">
                            {{ editingCookieCount > 0 ? `${$t('cookieReady')} · ${editingCookieCount}${$t('cookieUnit')}` : $t('cookieNone') }}
                        </span>
                        <span class="cookie-status-hint">{{ $t('cookieManageHint') }}</span>
                    </div>
                    <div class="cookie-action-grid">
                        <button class="outline" @click="openCookieImport">{{ $t('cookieManageImport') }}</button>
                        <button class="outline" @click="handleExportCookies('json')">{{ $t('menuExportCookieJson') }}</button>
                        <button class="outline" @click="handleExportCookies('netscape')">{{ $t('menuExportCookieNetscape') }}</button>
                        <button class="outline danger" @click="clearConfirmVisible = true">{{ $t('menuClearCookies') }}</button>
                    </div>
                    <div v-if="clearConfirmVisible" class="inline-confirm">
                        <span>{{ $t('cookieClearConfirm') }}</span>
                        <button class="outline" @click="clearConfirmVisible = false">{{ $t('cookieClearCancelAction') }}</button>
                        <button class="danger" @click="handleClearCookies">{{ $t('cookieClearConfirmAction') }}</button>
                    </div>
                </section>

                <section class="form-group advanced-group">
                    <button class="group-toggle" @click="advancedExpanded = !advancedExpanded">
                        <span class="group-title inline-title"><span class="group-index">5</span>{{ $t('editGroupAdvanced') }}</span>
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
                                    <input v-model.number="form.resW" type="number">
                                    <input v-model.number="form.resH" type="number">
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
                        <div v-if="settings.enableRemoteDebugging" class="form-field">
                            <label class="field-label">{{ $t('remoteDebugPortLabel') }}</label>
                            <input v-model.number="form.debugPort" type="number" :placeholder="$t('remoteDebugPortPlaceholder')">
                            <p class="field-hint">{{ $t('remoteDebugPortHint') }}</p>
                        </div>
                        <div v-if="settings.enableCustomArgs" class="form-field">
                            <label class="field-label">{{ $t('customArgsLabel') }}</label>
                            <textarea v-model="form.customArgs" rows="2" class="compact-textarea" placeholder="--start-maximized" spellcheck="false" autocomplete="off"></textarea>
                            <p class="field-hint">{{ $t('customArgsHint') }}</p>
                        </div>
                    </div>
                </section>
            </div>

            <div v-if="formNotice.text" class="form-notice" :class="formNotice.kind" role="alert">{{ formNotice.text }}</div>

            <div class="modal-footer">
                <button class="outline" @click="uiStore.closeEditModal">{{ $t('cancel') }}</button>
                <button :disabled="isSaving" @click="handleSave">{{ isSaving ? '...' : $t('save') }}</button>
            </div>
        </div>
    </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted, onUnmounted, nextTick } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';
import { useProxyStore } from '../store/useProxyStore';
import { profileService } from '../services/profile.service';
import { getUnsupportedXrayInsecureWarning } from '../utils/helpers';
import { getBrowserVersionPresetOptions, getWebglProfileOptions, kernelMajorVersion, getOptionLabel } from '../utils/fingerprintOptions';

const browserVersionPresetOptions = computed(() => getBrowserVersionPresetOptions());
const webglProfileOptions = computed(() => getWebglProfileOptions());

const uiStore = useUIStore();
const profileStore = useProfileStore();
const proxyStore = useProxyStore();

const settings = ref({});
const showUaWebglModify = ref(false);
const advancedExpanded = ref(false);
const clearConfirmVisible = ref(false);
const isSaving = ref(false);
const startupUrlsText = ref('');
const customProxyText = ref('');
const selectedProxyNodeId = ref('');
const proxyMode = ref('direct');
const modalBody = ref(null);
const formNotice = ref({ kind: '', text: '' });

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
    city: 'Auto (IP Based)',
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

const translate = (key) => (window.t ? window.t(key) : key);

const availableProxyNodes = computed(() => (proxyStore.settings.preProxies || [])
    .filter(node => node && node.id && String(node.url || '').trim()));

const editingProfile = computed(() => profileStore.profiles.find(profile => profile.id === uiStore.currentEditId) || null);
const editingCookieCount = computed(() => Math.max(0, Number(editingProfile.value?.cookieCount) || 0));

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

const filteredTimezones = computed(() => allTimezones
    .filter(timezone => timezone.toLowerCase().includes(timezoneSearch.value.toLowerCase()))
    .slice(0, 50));
const filteredCities = computed(() => allCities
    .filter(city => city.name.toLowerCase().includes(citySearch.value.toLowerCase()))
    .slice(0, 50));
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

function resolveProxyMode(profile) {
    const rawProxy = String(profile?.proxyStr || '').trim();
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

    form.timezone = fingerprint.timezone || 'Auto';
    timezoneSearch.value = form.timezone === NO_OVERRIDE_VALUE ? NO_OVERRIDE_LABEL : (form.timezone === 'Auto' ? AUTO_TIMEZONE_LABEL : form.timezone);
    form.city = fingerprint.city || null;
    form.geolocation = fingerprint.geolocation || null;
    citySearch.value = form.city === NO_OVERRIDE_VALUE ? NO_OVERRIDE_LABEL : (form.city || 'Auto (IP Based)');
    form.language = fingerprint.language || 'auto';
    const languageEntry = allLanguages.find(language => language.code === form.language);
    languageSearch.value = form.language === 'auto'
        ? AUTO_LANGUAGE_LABEL
        : (form.language === NO_OVERRIDE_VALUE ? NO_OVERRIDE_LABEL : (languageEntry ? languageEntry.name : AUTO_LANGUAGE_LABEL));

    startupUrlsText.value = (profile.startupUrls || []).join('\n');
    const resolvedProxy = resolveProxyMode(profile);
    proxyMode.value = resolvedProxy.mode;
    customProxyText.value = resolvedProxy.customText;
    selectedProxyNodeId.value = resolvedProxy.nodeId;
    advancedExpanded.value = false;
    clearConfirmVisible.value = false;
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
    if (proxyMode.value === 'direct') return '';
    if (proxyMode.value === 'existing') {
        const selectedNode = availableProxyNodes.value.find(node => node.id === selectedProxyNodeId.value);
        return String(selectedNode?.url || '').trim();
    }
    return String(customProxyText.value || '').trim();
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

onMounted(() => {
    window.addEventListener('mousedown', handleGlobalClick);
});

onUnmounted(() => {
    window.removeEventListener('mousedown', handleGlobalClick);
});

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
