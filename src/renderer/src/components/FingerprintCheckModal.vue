<template>
    <div v-show="uiStore.fingerprintCheckModalVisible" class="modal-overlay" @mousedown.self="uiStore.closeFingerprintCheckModal">
        <div class="modal-content fingerprint-check-modal">
            <div class="modal-header">
                <div class="fingerprint-heading">
                    <span>{{ $t('fingerprintCheckTitle') }}</span>
                    <span class="kernel-chip">{{ kernelLabel }}</span>
                    <span class="kernel-chip muted">{{ controlPlatformLabel }}</span>
                </div>
                <button class="fingerprint-close" :aria-label="$t('fingerprintClose')" @click="uiStore.closeFingerprintCheckModal">✕</button>
            </div>

            <div class="modal-body">
                <section class="fingerprint-section">
                    <div class="section-head">
                        <span class="section-title">{{ $t('fingerprintLaunchSection') }}</span>
                        <span class="section-note">{{ $t('fingerprintLaunchNote') }}</span>
                    </div>

                    <div class="launch-grid">
                        <label class="launch-field">
                            <span class="field-label">{{ $t('fingerprintProfileLabel') }}</span>
                            <select v-model="selectedProfileId" class="launch-select">
                                <option v-if="!profileOptions.length" value="">{{ $t('fingerprintNoProfile') }}</option>
                                <option v-for="profile in profileOptions" :key="profile.id" :value="profile.id">{{ profile.name }}</option>
                            </select>
                        </label>
                    </div>

                    <div class="site-grid">
                        <label v-for="site in checkSites" :key="site.id" class="site-item">
                            <input v-model="selectedSiteIds" type="checkbox" :value="site.id">
                            <span class="site-text">
                                <span class="site-name">{{ site.name }}</span>
                                <span class="site-url">{{ site.url }}</span>
                            </span>
                        </label>
                    </div>

                    <div class="launch-footer">
                        <span class="launch-hint">{{ $t('fingerprintSiteCountHint') }}{{ selectedSiteIds.length }}</span>
                        <button class="primary launch-action" :disabled="isOpening" @click="handleOpenCheckSites()">
                            {{ isOpening ? $t('fingerprintOpening') : $t('fingerprintOpenAction') }}
                        </button>
                    </div>
                </section>

                <section class="fingerprint-section">
                    <div class="section-head">
                        <span class="section-title">{{ $t('fingerprintBaselineSection') }}</span>
                        <span class="section-note">{{ $t('fingerprintBaselineNote') }}</span>
                    </div>

                    <div class="baseline-grid">
                        <label class="baseline-field">
                            <span class="field-label">{{ $t('fingerprintPixelscanLabel') }}</span>
                            <select v-model="draft.pixelscanStatus" class="baseline-input">
                                <option v-for="statusOption in pixelscanStatusOptions" :key="statusOption.value" :value="statusOption.value">
                                    {{ $t(statusOption.labelKey) }}
                                </option>
                            </select>
                        </label>

                        <label class="baseline-field">
                            <span class="field-label">{{ $t('fingerprintBrowserscanLabel') }}</span>
                            <input v-model="draft.browserscanScore" class="baseline-input" type="number" min="0" max="100" step="0.1" placeholder="0 - 100">
                        </label>

                        <label class="baseline-field">
                            <span class="field-label">{{ $t('fingerprintCreepjsGradeLabel') }}</span>
                            <input v-model="draft.creepjsGrade" class="baseline-input" type="text" maxlength="16" spellcheck="false" autocomplete="off" placeholder="A+ / B- / F">
                        </label>

                        <label class="baseline-field">
                            <span class="field-label">{{ $t('fingerprintCreepjsLiesLabel') }}</span>
                            <input v-model="draft.creepjsLies" class="baseline-input" type="number" min="0" max="999" step="1" placeholder="0 - 999">
                        </label>

                        <label class="baseline-field wide">
                            <span class="field-label">{{ $t('fingerprintNotesLabel') }}</span>
                            <input v-model="draft.notes" class="baseline-input" type="text" maxlength="500" spellcheck="false" autocomplete="off" :placeholder="$t('fingerprintNotesPlaceholder')">
                        </label>
                    </div>

                    <div class="baseline-footer">
                        <span class="launch-hint">{{ $t('fingerprintBaselineTargetHint') }}{{ selectedProfileName || $t('fingerprintProfileUnset') }}</span>
                        <button class="outline" :disabled="isSaving" @click="handleSaveBaseline">
                            {{ isSaving ? $t('fingerprintSaving') : $t('fingerprintSaveAction') }}
                        </button>
                    </div>
                </section>

                <section class="fingerprint-section">
                    <div class="section-head">
                        <span class="section-title">{{ $t('fingerprintHistorySection') }}</span>
                        <span class="section-note">{{ $t('fingerprintHistoryCount') }}{{ records.length }}</span>
                    </div>

                    <p v-if="!records.length" class="baseline-empty">{{ $t('fingerprintHistoryEmpty') }}</p>

                    <div v-else class="baseline-table-wrap">
                        <table class="baseline-table">
                            <thead>
                                <tr>
                                    <th class="col-profile">{{ $t('fingerprintColProfile') }}</th>
                                    <th class="col-kernel">{{ $t('fingerprintColKernel') }}</th>
                                    <th class="col-network">{{ $t('fingerprintColNetwork') }}</th>
                                    <th class="col-scores">{{ $t('fingerprintColScores') }}</th>
                                    <th class="col-time">{{ $t('fingerprintColRecordedAt') }}</th>
                                    <th class="col-action">{{ $t('fingerprintColActions') }}</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr v-for="record in records" :key="record.id">
                                    <td class="col-profile">
                                        <span class="record-name" :title="record.profileName">{{ record.profileName || $t('fingerprintProfileUnset') }}</span>
                                        <span v-if="record.notes" class="record-notes" :title="record.notes">{{ record.notes }}</span>
                                    </td>
                                    <td class="col-kernel">{{ record.kernelMajor ? `Core ${record.kernelMajor}` : '-' }}</td>
                                    <td class="col-network">
                                        <span class="network-chip" :class="record.proxyMode">{{ record.proxyMode === 'direct' ? $t('fingerprintNetworkDirect') : (record.proxyMode === 'unset' ? $t('fingerprintNetworkUnset') : $t('fingerprintNetworkProxy')) }}</span>
                                    </td>
                                    <td class="col-scores">
                                        <div class="score-chips">
                                            <span class="score-chip" :class="record.pixelscanStatus">{{ $t(statusLabelKey(record.pixelscanStatus)) }}</span>
                                            <span v-if="record.browserscanScore !== null" class="score-chip neutral">BS {{ record.browserscanScore }}</span>
                                            <span v-if="record.creepjsGrade" class="score-chip neutral">CJ {{ record.creepjsGrade }}</span>
                                            <span v-if="record.creepjsLies !== null" class="score-chip neutral">{{ record.creepjsLies }}{{ $t('fingerprintLiesSuffix') }}</span>
                                        </div>
                                    </td>
                                    <td class="col-time">{{ formatRecordedAt(record.recordedAt) }}</td>
                                    <td class="col-action">
                                        <button class="soft-danger record-delete" @click="handleDeleteBaseline(record)">{{ $t('fingerprintDeleteAction') }}</button>
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </section>

                <div v-if="notice.text" class="fingerprint-notice" :class="notice.kind" role="status">{{ notice.text }}</div>
            </div>

            <div class="modal-footer fingerprint-footer">
                <span class="footer-meta">{{ $t('fingerprintFooterMeta') }}</span>
                <button class="outline" @click="uiStore.closeFingerprintCheckModal">{{ $t('fingerprintClose') }}</button>
            </div>
        </div>
    </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { profileService } from '../services/profile.service';
import { promptCloudGuard, resolveCloudGuardError } from '../utils/cloudGuard';
import { promptIpGuard, resolveIpGuardError } from '../utils/ipGuard';

const uiStore = useUIStore();
const profileStore = useProfileStore();
const cloudAuthStore = useCloudAuthStore();

const checkSites = ref([]);
const selectedSiteIds = ref([]);
const records = ref([]);
const kernelSnapshot = ref(null);
const controlPlatform = ref('');
const selectedProfileId = ref('');
const isOpening = ref(false);
const isSaving = ref(false);
const notice = ref({ kind: '', text: '' });
const draft = reactive({
    pixelscanStatus: 'pass',
    browserscanScore: '',
    creepjsGrade: '',
    creepjsLies: '',
    notes: ''
});

const pixelscanStatusOptions = [
    { value: 'pass', labelKey: 'fingerprintStatusPass' },
    { value: 'warn', labelKey: 'fingerprintStatusWarn' },
    { value: 'fail', labelKey: 'fingerprintStatusFail' },
    { value: 'untested', labelKey: 'fingerprintStatusUntested' }
];

const STATUS_LABEL_KEYS = {
    pass: 'fingerprintStatusPass',
    warn: 'fingerprintStatusWarn',
    fail: 'fingerprintStatusFail',
    untested: 'fingerprintStatusUntested'
};

const PLATFORM_LABELS = {
    win32: 'Windows',
    darwin: 'macOS',
    linux: 'Linux'
};

const translate = (key) => (window.t ? window.t(key) : key);

const profileOptions = computed(() => profileStore.profiles || []);

const selectedProfileName = computed(() => {
    const target = profileOptions.value.find(profile => profile.id === selectedProfileId.value);
    return target ? String(target.name || '') : '';
});

const kernelLabel = computed(() => {
    const snapshot = kernelSnapshot.value;
    if (!snapshot) return 'Core';
    if (snapshot.engine === 'fingerprint-chromium') {
        return snapshot.major ? `FP Core ${snapshot.major}` : 'FP Core';
    }
    return snapshot.major ? `Core ${snapshot.major}` : 'Core';
});

const controlPlatformLabel = computed(() => PLATFORM_LABELS[controlPlatform.value] || translate('fingerprintPlatformUnknown'));

function statusLabelKey(status) {
    return STATUS_LABEL_KEYS[status] || 'fingerprintStatusUntested';
}

function formatRecordedAt(value) {
    const parsed = new Date(String(value || ''));
    if (Number.isNaN(parsed.getTime())) return '-';
    const pad = (input) => String(input).padStart(2, '0');
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
}

function showNotice(kind, text) {
    notice.value = { kind, text };
}

function resolveInitialProfileId() {
    const requested = String(uiStore.fingerprintCheckTargetProfile?.id || '');
    if (requested && profileOptions.value.some(profile => profile.id === requested)) return requested;
    return profileOptions.value[0]?.id || '';
}

function resetDraft() {
    draft.pixelscanStatus = 'pass';
    draft.browserscanScore = '';
    draft.creepjsGrade = '';
    draft.creepjsLies = '';
    draft.notes = '';
    isSaving.value = false;
    isOpening.value = false;
    notice.value = { kind: '', text: '' };
}

async function loadBaselines() {
    try {
        const payload = await profileService.getFingerprintBaselines();
        checkSites.value = payload?.sites || [];
        kernelSnapshot.value = payload?.kernelVersion || null;
        controlPlatform.value = payload?.platform || '';
        records.value = payload?.records || [];
        if (!selectedSiteIds.value.length) {
            selectedSiteIds.value = checkSites.value.map(site => site.id);
        }
        if (!selectedProfileId.value) {
            selectedProfileId.value = resolveInitialProfileId();
        }
    } catch (error) {
        showNotice('error', `${translate('fingerprintLoadFailed')} ${error.message || error}`);
    }
}

async function handleOpenCheckSites(allowIpDrift = false) {
    if (!cloudAuthStore.isLoggedIn) {
        showNotice('error', translate('fingerprintLoginRequired'));
        uiStore.openCloudAccount();
        return;
    }
    if (!selectedProfileId.value) {
        showNotice('error', translate('fingerprintNoProfile'));
        return;
    }
    const targetUrls = checkSites.value
        .filter(site => selectedSiteIds.value.includes(site.id))
        .map(site => site.url);
    if (!targetUrls.length) {
        showNotice('error', translate('fingerprintNoSite'));
        return;
    }
    isOpening.value = true;
    showNotice('', '');
    try {
        const result = await profileService.openUrls(selectedProfileId.value, targetUrls, { allowIpDrift });
        showNotice('success', `${translate('fingerprintOpenSuccess')} ${result?.openedCount || targetUrls.length}`);
    } catch (error) {
        const ipGuardResult = resolveIpGuardError(error.message);
        if (ipGuardResult) {
            showNotice('error', ipGuardResult.code === 'IP_DRIFT_BLOCKED'
                ? translate('ipDriftTitle')
                : translate('ipGeoUnavailable'));
            promptIpGuard(uiStore, ipGuardResult, () => handleOpenCheckSites(true));
        } else {
            const guardResult = resolveCloudGuardError(error.message);
            if (guardResult) {
                showNotice('error', guardResult.message);
                promptCloudGuard(uiStore, guardResult);
            } else {
                showNotice('error', `${translate('fingerprintOpenFailed')} ${error.message || error}`);
            }
        }
    } finally {
        isOpening.value = false;
    }
}

async function handleSaveBaseline() {
    if (!selectedProfileId.value) {
        showNotice('error', translate('fingerprintNoProfile'));
        return;
    }
    isSaving.value = true;
    showNotice('', '');
    try {
        const payload = await profileService.saveFingerprintBaseline({
            profileId: selectedProfileId.value,
            pixelscanStatus: draft.pixelscanStatus,
            browserscanScore: draft.browserscanScore,
            creepjsGrade: draft.creepjsGrade,
            creepjsLies: draft.creepjsLies,
            notes: draft.notes
        });
        records.value = payload?.records || [];
        resetDraft();
        showNotice('success', translate('fingerprintSaveSuccess'));
    } catch (error) {
        showNotice('error', `${translate('fingerprintSaveFailed')} ${error.message || error}`);
    } finally {
        isSaving.value = false;
    }
}

async function handleDeleteBaseline(record) {
    try {
        const payload = await profileService.deleteFingerprintBaseline(record.id);
        records.value = payload?.records || [];
        showNotice('success', translate('fingerprintDeleteSuccess'));
    } catch (error) {
        showNotice('error', `${translate('fingerprintDeleteFailed')} ${error.message || error}`);
    }
}

watch(() => uiStore.fingerprintCheckModalVisible, (visible) => {
    if (!visible) return;
    resetDraft();
    selectedProfileId.value = resolveInitialProfileId();
    loadBaselines();
});

onMounted(() => {
    loadBaselines();
});
</script>

<style scoped>
.fingerprint-check-modal {
    width: 720px;
    max-width: 92vw;
    max-height: 86vh;
    font-variant-numeric: tabular-nums;
}

.fingerprint-heading {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.kernel-chip {
    flex-shrink: 0;
    padding: 3px 8px;
    font-family: var(--font-mono);
    font-size: 10px;
    font-weight: 600;
    color: var(--accent);
    background: var(--accent-soft);
    border: 1px solid var(--accent-border);
    border-radius: 999px;
    letter-spacing: 0.02em;
}

.kernel-chip.muted {
    color: var(--text-secondary);
    background: var(--chip-neutral-bg);
    border-color: var(--border);
}

.fingerprint-close {
    width: 26px;
    height: 26px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 14px;
}

.fingerprint-section {
    padding: 12px;
    margin-bottom: 10px;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
}

.section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 10px;
}

.section-title {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-primary);
}

.section-note {
    flex: 1;
    font-size: 10px;
    line-height: 1.5;
    color: var(--text-muted);
    text-align: right;
}

.launch-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
}

.launch-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
}

.field-label {
    font-size: 11px;
    font-weight: 500;
    color: var(--text-secondary);
}

.launch-select {
    width: 100%;
    margin: 0;
}

.site-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    margin-top: 10px;
}

.site-item {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    padding: 8px 10px;
    background: var(--surface-hover);
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
    cursor: pointer;
}

.site-item input {
    width: 13px;
    height: 13px;
    margin: 1px 0 0;
    flex-shrink: 0;
}

.site-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.site-name {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-primary);
}

.site-url {
    font-size: 10px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.launch-footer,
.baseline-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 12px;
}

.launch-hint {
    font-size: 10px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.launch-action {
    flex-shrink: 0;
}

.baseline-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
}

.baseline-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
}

.baseline-field.wide {
    grid-column: span 4;
}

.fingerprint-check-modal .baseline-input {
    width: 100%;
    margin: 0;
    padding: 6px 9px;
    font-size: 11px;
    background: var(--input-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
}

.baseline-empty {
    margin: 0;
    padding: 18px 0;
    font-size: 11px;
    color: var(--text-muted);
    text-align: center;
}

.baseline-table-wrap {
    max-height: 232px;
    overflow-y: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
}

.baseline-table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    font-size: 11px;
}

.baseline-table th {
    position: sticky;
    top: 0;
    z-index: 1;
    padding: 7px 9px;
    font-size: 10px;
    font-weight: 600;
    color: var(--text-secondary);
    text-align: left;
    background: var(--surface-hover);
    border-bottom: 1px solid var(--border);
    white-space: nowrap;
}

.baseline-table td {
    padding: 8px 9px;
    color: var(--text-primary);
    vertical-align: top;
    border-bottom: 1px solid var(--border);
}

.baseline-table tbody tr:last-child td {
    border-bottom: none;
}

.col-profile {
    width: 132px;
}

.col-kernel {
    width: 66px;
}

.col-network {
    width: 60px;
}

.col-scores {
    width: 214px;
}

.col-time {
    width: 112px;
    white-space: nowrap;
}

.col-action {
    width: 66px;
}

.record-name {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 500;
}

.record-notes {
    display: block;
    margin-top: 2px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 10px;
    color: var(--text-muted);
}

.network-chip {
    display: inline-flex;
    align-items: center;
    height: 18px;
    padding: 0 6px;
    font-size: 10px;
    color: var(--chip-neutral-text);
    background: var(--chip-neutral-bg);
    border-radius: 999px;
}

.network-chip.proxy {
    color: var(--accent);
    background: var(--accent-soft);
}

.score-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    min-width: 0;
}

.score-chip {
    display: inline-flex;
    align-items: center;
    height: 18px;
    padding: 0 5px;
    font-size: 10px;
    font-weight: 500;
    color: var(--chip-neutral-text);
    background: var(--chip-neutral-bg);
    border-radius: 999px;
    white-space: nowrap;
}

.score-chip.pass {
    color: #00701F;
    background: var(--success-soft);
}

.score-chip.warn {
    color: var(--warning);
    background: var(--warning-soft);
}

.score-chip.fail {
    color: var(--danger);
    background: var(--danger-soft);
}

.score-chip.untested {
    color: var(--text-muted);
    background: var(--tag-bg);
}

.record-delete {
    height: 22px;
    padding: 0 8px;
    font-size: 10px;
}

.fingerprint-notice {
    margin-bottom: 4px;
    padding: 9px 12px;
    font-size: 11px;
    line-height: 1.5;
    border-radius: var(--radius-control);
    word-break: break-word;
}

.fingerprint-notice.error {
    color: var(--danger);
    background: var(--danger-soft);
    border: 1px solid #FBC9C2;
}

.fingerprint-notice.success {
    color: #00701F;
    background: var(--success-soft);
    border: 1px solid #B7EBC1;
}

.fingerprint-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
}

.footer-meta {
    font-size: 10px;
    color: var(--text-muted);
}
</style>
