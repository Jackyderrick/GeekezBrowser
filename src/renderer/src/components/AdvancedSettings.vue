<template>
    <div class="advanced-settings">
        <details class="advanced-group">
            <summary class="advanced-summary">
                <h3><SlidersHorizontal :size="17" aria-hidden="true" />{{ $t('advancedBrowser') }}</h3>
                <ChevronDown :size="16" class="advanced-chevron" aria-hidden="true" />
            </summary>
            <div class="advanced-content">
                <label v-for="option in switches" :key="option.field" class="setting-row">
                    <span class="setting-label">{{ $t(option.label) }}</span>
                    <input class="setting-switch" type="checkbox" role="switch" :checked="settings[option.field]" :disabled="changing" @change="update(option.method, $event.target.checked)">
                </label>
                <p v-if="settings.enableUaWebglModify" class="setting-notice">{{ $t('uaWebglToggleWarn') }}</p>
                <div class="setting-row">
                    <label for="advanced-close">{{ $t('advancedClose') }}</label>
                    <select id="advanced-close" :value="settings.closeBehavior" :disabled="changing" @change="update('setCloseBehavior', $event.target.value)">
                        <option value="tray">{{ $t('closeBehaviorTray') }}</option>
                        <option value="quit">{{ $t('closeBehaviorQuit') }}</option>
                    </select>
                </div>
                <div class="setting-row watermark-row">
                    <span>{{ $t('advancedWatermark') }}</span>
                    <div class="segmented-options" role="radiogroup" :aria-label="$t('advancedWatermark')">
                        <label v-for="mode in ['off', 'enhanced', 'banner']" :key="mode" :class="{ selected: settings.watermarkStyle === mode }">
                            <input type="radio" name="advanced-watermark" :value="mode" :checked="settings.watermarkStyle === mode" :disabled="changing" @change="update('saveWatermarkStyle', mode)">
                            {{ $t('advancedWatermark_' + mode) }}
                        </label>
                    </div>
                </div>
                <div class="setting-row watermark-row">
                    <span>{{ $t('humanTypingSpeedTitle') }}</span>
                    <div class="segmented-options" role="radiogroup" :aria-label="$t('humanTypingSpeedTitle')">
                        <label v-for="speed in ['fast', 'normal', 'slow']" :key="speed" :class="{ selected: settings.humanTypingSpeed === speed }">
                            <input type="radio" name="advanced-human-typing-speed" :value="speed" :checked="settings.humanTypingSpeed === speed" :disabled="changing" @change="update('saveHumanTypingSpeed', speed)">
                            {{ $t('humanTypingSpeed_' + speed) }}
                        </label>
                    </div>
                </div>
            </div>
        </details>

        <details class="advanced-group">
            <summary class="advanced-summary">
                <h3><Cpu :size="17" aria-hidden="true" />{{ $t('kernelSection') }}</h3>
                <span v-if="settings.kernelBusy" class="connection-status">{{ $t('kernelDownloading') }}</span>
                <ChevronDown :size="16" class="advanced-chevron" aria-hidden="true" />
            </summary>
            <div class="advanced-content">
                <div class="setting-row">
                    <span>{{ $t('kernelActiveEngine') }}</span>
                    <span class="about-value">{{ activeKernelLabel }}</span>
                </div>
                <div class="setting-row kernel-path-row">
                    <span>{{ $t('kernelStorageDir') }}</span>
                    <code class="kernel-path">{{ kernelStatus?.kernelsDir || '—' }}</code>
                </div>
                <div class="setting-row watermark-row">
                    <span>{{ $t('kernelEngineMode') }}</span>
                    <div class="segmented-options" role="radiogroup" :aria-label="$t('kernelEngineMode')">
                        <label v-for="mode in kernelModes" :key="mode" :class="{ selected: settings.kernelEngine === mode }">
                            <input type="radio" name="kernel-engine" :value="mode" :checked="settings.kernelEngine === mode" :disabled="changing || settings.kernelBusy" @change="changeKernelEngine(mode)">
                            {{ $t('kernelEngine_' + mode) }}
                        </label>
                    </div>
                </div>
                <div class="setting-actions">
                    <span class="setting-muted">{{ kernelInstallSummary }}</span>
                    <button class="outline" :disabled="changing || settings.kernelBusy || !kernelStatus?.manageable" @click="downloadKernel">
                        <Download :size="15" />{{ settings.kernelBusy ? $t('kernelDownloading') : $t('kernelDownload') }}
                    </button>
                    <button class="outline settings-icon-button" :disabled="changing || settings.kernelBusy || !installedKernel" :title="$t('kernelRemove')" :aria-label="$t('kernelRemove')" @click="removeKernel">
                        <Trash2 :size="15" />
                    </button>
                </div>
                <div v-if="kernelProgressVisible" class="kernel-progress" role="status">
                    <div class="kernel-progress-bar"><span :style="{ width: kernelPercent + '%' }"></span></div>
                    <span class="setting-muted">{{ kernelProgressLabel }}</span>
                </div>
                <p class="setting-muted kernel-hint">{{ $t('kernelManageHint') }}</p>
            </div>
        </details>

        <details class="advanced-group">
            <summary class="advanced-summary">
                <h3><Cable :size="17" aria-hidden="true" />{{ $t('advancedApi') }}</h3>
                <span v-if="settings.apiRunning" class="connection-status">{{ $t('apiRunning') }}</span>
                <ChevronDown :size="16" class="advanced-chevron" aria-hidden="true" />
            </summary>
            <div class="advanced-content">
                <label class="setting-row">
                    <span>{{ $t('advancedApiEnabled') }}</span>
                    <input class="setting-switch" type="checkbox" role="switch" :checked="settings.enableApiServer" :disabled="changing || settings.apiStarting" @change="update('toggleApiServer', $event.target.checked)">
                </label>
                <div v-if="settings.enableApiServer" class="api-controls">
                    <label for="advanced-port">{{ $t('apiPort') }}</label>
                    <input id="advanced-port" v-model.number="port" type="number" min="1024" max="65535">
                    <button class="outline settings-icon-button" :title="$t('save')" :aria-label="$t('save')" :disabled="changing || settings.apiStarting" @click="savePort"><Check :size="16" /></button>
                    <button class="outline" :disabled="changing || settings.apiStarting" @click="copyApiToken"><Copy :size="15" />{{ $t('apiCopyToken') }}</button>
                    <button class="outline" :disabled="changing || settings.apiStarting" @click="copyApiExportToken"><Copy :size="15" />{{ $t('apiCopyExportToken') }}</button>
                    <code>http://localhost:{{ settings.apiPort }}</code>
                </div>
                <p v-if="settings.apiStarting" class="setting-message" role="status">{{ $t('apiStarting') }}</p>
                <p v-if="notice" class="setting-message" role="status">{{ notice }}</p>
            </div>
        </details>

        <details class="advanced-group">
            <summary class="advanced-summary">
                <h3><FolderOpen :size="17" aria-hidden="true" />{{ $t('advancedDataDirectory') }}</h3>
                <ChevronDown :size="16" class="advanced-chevron" aria-hidden="true" />
            </summary>
            <div class="advanced-content">
                <div class="directory-value" id="currentDataPath">{{ settings.currentDataPath || $t('dataPathLoading') }}</div>
                <div class="setting-actions">
                    <span class="setting-muted">{{ $t(settings.isDefaultDataPath ? 'dataPathDefault' : 'dataPathCustom') }}</span>
                    <button class="outline" :disabled="changing" @click="selectDirectory"><FolderOpen :size="15" />{{ $t('advancedChangeDirectory') }}</button>
                    <button class="outline settings-icon-button" :disabled="changing || settings.isDefaultDataPath" :title="$t('dataPathReset')" :aria-label="$t('dataPathReset')" @click="resetDirectory"><RotateCcw :size="15" /></button>
                </div>
                <p v-if="restartRequired" class="setting-notice" role="status">{{ $t('dataPathRestart') }}</p>
            </div>
        </details>

        <details class="advanced-group">
            <summary class="advanced-summary">
                <h3><SlidersHorizontal :size="17" aria-hidden="true" />{{ $t('advancedAbout') }}</h3>
                <ChevronDown :size="16" class="advanced-chevron" aria-hidden="true" />
            </summary>
            <div class="advanced-content">
                <div class="setting-row">
                    <span>{{ $t('advancedAppVersion') }}</span>
                    <span class="about-value">{{ appVersion || '—' }}</span>
                </div>
                <div class="setting-row">
                    <span>{{ $t('advancedKernelVersion') }}</span>
                    <span class="about-value">{{ kernelVersion || '—' }}</span>
                </div>
            </div>
        </details>
        <p v-if="error" class="setting-error" role="alert">{{ error }}</p>
    </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { SlidersHorizontal, Cable, Check, Copy, FolderOpen, RotateCcw, ChevronDown, Cpu, Download, Trash2 } from '@lucide/vue';
import { useSettingsStore } from '../store/useSettingsStore';
import { useUIStore } from '../store/useUIStore';
import { settingService } from '../services/setting.service';
import { ipcService } from '../services/ipc.service';

const settings = useSettingsStore();
const ui = useUIStore();
const port = ref(settings.apiPort);
const changing = ref(false);
const error = ref('');
const notice = ref('');
const restartRequired = ref(false);
const appVersion = ref('');
const kernelVersion = ref('');
const appKernelSnapshot = ref(null);
const kernelProgressUnsubscribe = ref(null);
const kernelModes = ['auto', 'fingerprint-chromium', 'standard-chromium'];
const KERNEL_PHASE_KEYS = {
    downloading: 'kernelPhaseDownloading',
    verifying: 'kernelPhaseVerifying',
    extracting: 'kernelPhaseExtracting',
    ready: 'kernelPhaseReady',
    error: 'kernelPhaseError'
};
const kernelStatus = computed(() => settings.kernelStatus);
const managedKernelId = computed(() => kernelStatus.value?.catalog?.[0]?.id || 'fingerprint-chromium-148.0.7778.215-win32-x64');
const installedKernel = computed(() => (kernelStatus.value?.managedKernels || []).find(kernel => kernel.id === managedKernelId.value) || null);
const bundledKernel = computed(() => (kernelStatus.value?.bundledKernels || []).find(kernel => kernel.id === managedKernelId.value) || null);
const activeKernelLabel = computed(() => {
    const active = kernelStatus.value?.activeKernel;
    if (!active) return window.t('kernelNotInstalled');
    if (active.engine === 'fingerprint-chromium') {
        return active.major ? `Fingerprint Core ${active.major}` : 'Fingerprint Core';
    }
    const major = active.major || appKernelSnapshot.value?.major;
    return major ? `Chromium ${major}` : 'Chromium';
});
const kernelInstallSummary = computed(() => {
    if (installedKernel.value) return `v${installedKernel.value.version} · ${formatMegabytes(kernelStatus.value?.catalog?.[0]?.sizeBytes)} MB`;
    if (bundledKernel.value) return `v${bundledKernel.value.version} · ${window.t('kernelBundledTag')}`;
    return window.t('kernelNotInstalled');
});
const kernelProgressVisible = computed(() => Boolean(settings.kernelProgress) || settings.kernelBusy);
const kernelPercent = computed(() => {
    const percent = Number(settings.kernelProgress?.percent);
    return Number.isFinite(percent) ? Math.max(0, Math.min(100, Math.round(percent))) : 0;
});
const kernelProgressLabel = computed(() => {
    const progress = settings.kernelProgress;
    if (!progress) return window.t('kernelDownloading');
    const phaseKey = KERNEL_PHASE_KEYS[progress.phase] || 'kernelPhaseDownloading';
    const downloaded = formatMegabytes(progress.downloadedBytes);
    const total = formatMegabytes(progress.totalBytes);
    return `${window.t(phaseKey)} · ${kernelPercent.value}% · ${downloaded} / ${total} MB`;
});
onMounted(async () => {
    const info = await ipcService.getAppInfo().catch(() => null);
    if (info?.version) appVersion.value = `v${info.version}`;
    appKernelSnapshot.value = info?.kernelSnapshot || null;
    kernelVersion.value = describeKernelSnapshot(appKernelSnapshot.value);
    await settings.loadKernelStatus();
    kernelProgressUnsubscribe.value = settingService.onKernelDownloadProgress((progress) => {
        settings.kernelProgress = progress;
    });
});
onUnmounted(() => {
    if (typeof kernelProgressUnsubscribe.value === 'function') kernelProgressUnsubscribe.value();
});
const switches = [
    { field: 'enableUaWebglModify', method: 'toggleUaWebglModify', label: 'advancedUa' },
    { field: 'enableRemoteDebugging', method: 'toggleRemoteDebugging', label: 'advancedDebug' },
    { field: 'enableCustomArgs', method: 'toggleCustomArgs', label: 'advancedArgs' }
];
watch(() => settings.apiPort, value => { port.value = value; });

function describeKernelSnapshot(snapshot) {
    if (!snapshot) return '';
    if (snapshot.engine === 'fingerprint-chromium') {
        return snapshot.major ? `Fingerprint Core ${snapshot.major}` : 'Fingerprint Core';
    }
    return snapshot.major ? `Chromium ${snapshot.major}` : '';
}

function formatMegabytes(bytes) {
    const value = Number(bytes);
    if (!Number.isFinite(value) || value <= 0) return '0.0';
    return (value / 1048576).toFixed(1);
}

async function update(method, value) {
    changing.value = true;
    error.value = '';
    notice.value = '';
    try { await settings[method](value); }
    catch (caught) { error.value = caught.message; await settings.loadSettings(); }
    finally { changing.value = false; }
}
async function changeKernelEngine(mode) {
    changing.value = true;
    error.value = '';
    notice.value = '';
    try {
        await settings.setKernelEngine(mode);
        await refreshKernelVersionLabel();
    } catch (caught) { error.value = caught.message; }
    finally { changing.value = false; }
}
async function refreshKernelVersionLabel() {
    const info = await ipcService.getAppInfo().catch(() => null);
    appKernelSnapshot.value = info?.kernelSnapshot || null;
    kernelVersion.value = describeKernelSnapshot(appKernelSnapshot.value);
}
async function downloadKernel() {
    error.value = '';
    notice.value = '';
    try {
        await settings.downloadKernel(managedKernelId.value);
        notice.value = window.t('kernelPhaseReady');
        await refreshKernelVersionLabel();
    } catch (caught) { error.value = caught.message; }
}
async function removeKernel() {
    error.value = '';
    notice.value = '';
    try {
        await settings.removeKernel(managedKernelId.value);
        await refreshKernelVersionLabel();
    } catch (caught) { error.value = caught.message; }
}
async function savePort() {
    if (!Number.isInteger(port.value) || port.value < 1024 || port.value > 65535) { error.value = window.t('apiPortInvalid'); return; }
    await update('saveApiPort', port.value);
}
async function copyApiToken() {
    error.value = '';
    notice.value = '';
    try {
        const result = await settingService.copyApiToken();
        if (!result?.success) throw new Error(result?.error || window.t('apiTokenCopyFailed'));
        notice.value = window.t('apiTokenCopied');
    } catch (caught) { error.value = caught.message; }
}
async function copyApiExportToken() {
    error.value = '';
    notice.value = '';
    try {
        const result = await settingService.copyApiExportToken();
        if (result?.canceled) return;
        if (!result?.success) throw new Error(result?.error || window.t('apiExportTokenCopyFailed'));
        notice.value = window.t('apiExportTokenCopied');
    } catch (caught) { error.value = caught.message; }
}
async function selectDirectory() {
    const directory = await settingService.selectDataDirectory();
    if (!directory) return;
    ui.showConfirm(window.t('dataPathConfirmMigrate'), async () => {
        changing.value = true;
        try {
            const result = await settingService.setDataDirectory(directory, true);
            if (!result.success) throw new Error(result.error);
            restartRequired.value = true;
            await settings.loadSettings();
        } catch (caught) { error.value = caught.message; }
        finally { changing.value = false; }
    });
}
function resetDirectory() {
    ui.showConfirm(window.t('dataPathConfirmReset'), async () => {
        changing.value = true;
        try {
            const result = await settingService.resetDataDirectory();
            if (!result.success) throw new Error(result.error || window.t('dataPathError'));
            restartRequired.value = true;
            await settings.loadSettings();
        } catch (caught) { error.value = caught.message; }
        finally { changing.value = false; }
    });
}
</script>

<style>
.advanced-settings { min-width: 0; padding: 0 10px 12px; color: var(--text-primary); font-size: 13px; letter-spacing: 0; }
.advanced-settings *, .advanced-settings button, .advanced-settings input, .advanced-settings select { -webkit-app-region: no-drag; letter-spacing: 0; }
.advanced-group { border-bottom: 1px solid var(--border); }
.advanced-group:last-of-type { border-bottom: 0; }
.advanced-summary { display: flex; align-items: center; gap: 12px; min-height: 56px; box-sizing: border-box; padding: 16px 2px; border-radius: 4px; list-style: none; cursor: pointer; }
.advanced-summary::-webkit-details-marker { display: none; }
.advanced-summary:hover { background: var(--input-bg); }
.advanced-summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.advanced-summary h3 { display: flex; flex: 1; min-width: 0; align-items: center; gap: 9px; margin: 0; color: var(--text-primary); font-size: 14px; font-weight: 600; line-height: 1.5; overflow-wrap: anywhere; }
.advanced-summary h3 > svg { color: var(--accent); flex-shrink: 0; }
.advanced-chevron { flex: 0 0 16px; color: var(--text-secondary); transform: rotate(-90deg); }
.advanced-group[open] > .advanced-summary > .advanced-chevron { transform: rotate(0); }
.advanced-content { padding: 0 2px 20px; }
.setting-row { box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 44px; margin: 0; padding: 8px 0; }
.setting-label { min-width: 0; }
.advanced-settings input.setting-switch { appearance: none; position: relative; flex: 0 0 36px; width: 36px; height: 21px; margin: 0; padding: 0; border: 1px solid var(--border); border-radius: 12px; background: var(--input-bg); cursor: pointer; box-shadow: none; }
.advanced-settings input.setting-switch::after { content: ''; position: absolute; top: 3px; left: 3px; width: 13px; height: 13px; border-radius: 50%; background: var(--text-secondary); transition: transform .15s ease; }
.advanced-settings input.setting-switch:checked { background: var(--accent); border-color: var(--accent); }
.advanced-settings input.setting-switch:checked::after { transform: translateX(15px); background: var(--card-bg); }
.advanced-settings input:focus-visible, .advanced-settings button:focus-visible, .advanced-settings select:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.advanced-settings input:disabled, .advanced-settings button:disabled { opacity: .5; cursor: not-allowed; }
.advanced-settings .setting-row select { width: auto; max-width: 65%; font-size: 12px; margin: 0; padding: 8px; }
.segmented-options { display: flex; padding: 3px; gap: 3px; border: 1px solid var(--border); border-radius: 6px; background: var(--input-bg); }
.segmented-options label { position: relative; display: flex; align-items: center; justify-content: center; min-height: 28px; padding: 0 10px; color: var(--text-secondary); border-radius: 4px; cursor: pointer; font-size: 12px; }
.segmented-options label.selected { background: var(--card-bg); color: var(--accent); box-shadow: var(--shadow-card); }
.segmented-options input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.segmented-options label:has(input:focus-visible) { outline: 2px solid var(--accent); }
.advanced-settings button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 34px; padding: 0 12px; font-size: 12px; text-transform: none; border-radius: 6px; white-space: normal; line-height: 1.4; }
.advanced-settings .settings-icon-button { width: 34px; min-width: 34px; height: 34px; padding: 0; flex-shrink: 0; }
.setting-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
.setting-actions > .setting-muted { margin-right: auto; }
.setting-muted { color: var(--text-secondary); font-size: 12px; }
.setting-notice, .setting-error, .setting-message { margin: 10px 0 0; font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.setting-notice { color: var(--warning); }
.setting-error { color: var(--danger); }
.setting-message { color: var(--text-secondary); }
.connection-status { margin-left: auto; font-size: 11px; font-weight: 400; color: var(--success); }
.directory-value { padding: 12px; background: var(--input-bg); border: 1px solid var(--border); border-radius: 6px; font: 12px/1.6 var(--font-mono); overflow-wrap: anywhere; }
.api-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 6px 0; }
.advanced-settings .api-controls input { width: 90px; margin: 0; font-size: 12px; padding: 8px; }
.api-controls code { width: 100%; margin-top: 4px; color: var(--text-secondary); font-size: 12px; }
.kernel-path-row { align-items: flex-start; flex-direction: column; gap: 6px; }
.kernel-path { width: 100%; box-sizing: border-box; padding: 10px 12px; background: var(--input-bg); border: 1px solid var(--border); border-radius: 6px; font: 12px/1.6 var(--font-mono); overflow-wrap: anywhere; }
.kernel-progress { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; }
.kernel-progress-bar { height: 6px; border-radius: 3px; background: var(--input-bg); border: 1px solid var(--border); overflow: hidden; }
.kernel-progress-bar span { display: block; height: 100%; background: var(--accent); transition: width .2s ease; }
.kernel-hint { margin: 10px 0 0; line-height: 1.6; }
@media (max-width: 540px) { .advanced-settings { padding: 0 2px 8px; } .watermark-row { flex-wrap: wrap; } .advanced-settings .setting-row select { max-width: 60%; } }
</style>
