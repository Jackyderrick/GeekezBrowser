<template>
    <div
        id="launchFailureModal"
        class="modal-overlay launch-failure-overlay"
        :class="{ active: uiStore.launchFailureModalVisible }"
        role="dialog"
        aria-modal="true"
        :aria-hidden="!uiStore.launchFailureModalVisible"
        @mousedown.self="closeModal"
    >
        <div class="modal-content launch-failure-modal ui-modal-shell">
            <div class="modal-header launch-failure-header">
                <div class="launch-failure-heading">
                    <span class="launch-failure-mark" aria-hidden="true">!</span>
                    <span>{{ modalTitle }}</span>
                </div>
                <button
                    type="button"
                    class="ui-modal-close"
                    data-action="close-launch-failure"
                    :disabled="busy"
                    :aria-label="$t('btnClose')"
                    @click="closeModal"
                >
                    ✕
                </button>
            </div>

            <div v-if="isBatch && uiStore.launchFailureBatch" class="launch-failure-summary">
                <span class="launch-summary-pill">
                    <span>{{ $t('batchLaunchTotalLabel') }}</span>
                    <span class="launch-summary-num">{{ uiStore.launchFailureBatch.totalCount }}</span>
                </span>
                <span class="launch-summary-pill success">
                    <span>{{ $t('batchLaunchSucceededLabel') }}</span>
                    <span class="launch-summary-num">{{ uiStore.launchFailureBatch.succeededIds.length }}</span>
                </span>
                <span class="launch-summary-pill danger">
                    <span>{{ $t('batchLaunchFailedLabel') }}</span>
                    <span class="launch-summary-num">{{ failedCount }}</span>
                </span>
                <span v-if="uiStore.launchFailureBatch.attemptCount > 1" class="launch-summary-pill">
                    <span>{{ $t('batchLaunchRetryCountLabel') }}</span>
                    <span class="launch-summary-num">{{ uiStore.launchFailureBatch.attemptCount }}</span>
                </span>
            </div>

            <p class="launch-failure-hint">{{ modalHint }}</p>

            <div class="launch-failure-list">
                <div v-for="item in displayItems" :key="item.id || 'single'" class="launch-failure-card">
                    <div class="failure-card-head">
                        <div class="failure-identity">
                            <span class="failure-name" :title="item.name">{{ item.name }}</span>
                            <span class="failure-id">#{{ item.shortId }}</span>
                        </div>
                        <span class="failure-category" :class="`cat-${item.category}`">{{ item.categoryLabel }}</span>
                    </div>

                    <div class="failure-meta-grid">
                        <div class="failure-meta-row">
                            <span class="failure-label">{{ $t('diagFieldProxy') }}</span>
                            <span class="failure-value mono">{{ item.proxySummary }}</span>
                        </div>
                        <div class="failure-meta-row">
                            <span class="failure-label">{{ $t('diagFieldStage') }}</span>
                            <span class="failure-value">{{ item.stageLabel }}</span>
                        </div>
                        <div class="failure-meta-row">
                            <span class="failure-label">{{ $t('diagFieldReason') }}</span>
                            <span class="failure-value reason">{{ item.reason }}</span>
                        </div>
                        <div class="failure-meta-row">
                            <span class="failure-label">{{ $t('diagFieldNextStep') }}</span>
                            <span class="failure-value">{{ item.nextStep }}</span>
                        </div>
                    </div>

                    <div class="failure-card-actions">
                        <button
                            v-if="item.actionType === 'edit-profile'"
                            type="button"
                            class="outline failure-action"
                            data-action="edit-profile"
                            :disabled="busy"
                            @click="handleEditProfile(item)"
                        >
                            {{ $t('diagActionEditProfile') }}
                        </button>
                        <button
                            v-if="item.actionType === 'open-account'"
                            type="button"
                            class="outline failure-action"
                            data-action="open-account"
                            :disabled="busy"
                            @click="handleOpenAccount"
                        >
                            {{ $t('diagActionOpenAccount') }}
                        </button>
                        <button
                            v-if="item.actionType === 'open-kernel-settings'"
                            type="button"
                            class="outline failure-action"
                            data-action="open-kernel-settings"
                            :disabled="busy"
                            @click="handleOpenKernelSettings"
                        >
                            {{ $t('diagActionKernelSettings') }}
                        </button>
                        <button
                            v-if="!isBatch"
                            type="button"
                            class="primary failure-action"
                            data-action="retry-single"
                            :disabled="busy"
                            @click="retrySingle(false)"
                        >
                            {{ busy ? $t('batchLaunchRetrying') : $t('diagActionRetry') }}
                        </button>
                        <button
                            v-if="!isBatch && item.category === 'ip-drift'"
                            type="button"
                            class="primary failure-action"
                            data-action="retry-allow-drift"
                            :disabled="busy"
                            @click="retrySingle(true)"
                        >
                            {{ $t('diagActionRetryAllowDrift') }}
                        </button>
                        <button
                            type="button"
                            class="soft-danger failure-action"
                            :data-action="isBatch ? 'copy-item-diagnostics' : 'copy-diagnostics'"
                            @click="copyDiagnostics(item)"
                        >
                            {{ $t('diagActionCopyDiagnostics') }}
                        </button>
                        <button
                            type="button"
                            class="outline failure-action"
                            data-action="toggle-details"
                            @click="toggleDetails(item)"
                        >
                            {{ isExpanded(item) ? $t('diagCollapseDetails') : $t('diagExpandDetails') }}
                        </button>
                    </div>

                    <div v-if="isExpanded(item)" class="failure-details">
                        <div class="failure-detail-row">
                            <span class="failure-label">{{ $t('diagFieldCategory') }}</span>
                            <span class="failure-value">{{ item.categoryLabel }}</span>
                        </div>
                        <div class="failure-detail-row">
                            <span class="failure-label">{{ $t('diagFieldCode') }}</span>
                            <span class="failure-value mono">{{ item.code }}</span>
                        </div>
                        <div class="failure-detail-row">
                            <span class="failure-label">{{ $t('diagFieldProfileId') }}</span>
                            <span class="failure-value mono">{{ item.id }}</span>
                        </div>
                        <div class="failure-detail-row">
                            <span class="failure-label">{{ $t('diagFieldRetryable') }}</span>
                            <span class="failure-value">{{ item.retryable ? $t('diagRetryableYes') : $t('diagRetryableNo') }}</span>
                        </div>
                        <div class="failure-detail-block">
                            <span class="failure-label">{{ $t('diagDetailLabel') }}</span>
                            <pre class="failure-detail-pre">{{ item.detail || $t('diagNoDetail') }}</pre>
                        </div>
                        <div v-if="item.logTail" class="failure-detail-block">
                            <span class="failure-label">{{ $t('diagLogTailLabel') }}</span>
                            <pre class="failure-detail-pre">{{ item.logTail }}</pre>
                        </div>
                    </div>
                </div>
            </div>

            <div class="modal-footer launch-failure-footer">
                <button
                    v-if="isBatch"
                    type="button"
                    class="outline failure-footer-button"
                    data-action="copy-all-diagnostics"
                    :disabled="displayItems.length === 0"
                    @click="copyDiagnostics()"
                >
                    {{ $t('diagActionCopyAll') }}
                </button>
                <button
                    type="button"
                    class="outline failure-footer-button"
                    data-action="close-launch-failure-footer"
                    :disabled="busy"
                    @click="closeModal"
                >
                    {{ $t('btnClose') }}
                </button>
                <button
                    v-if="isBatch"
                    type="button"
                    class="primary failure-footer-button"
                    data-action="retry-failed"
                    :disabled="busy || failedCount === 0"
                    @click="retryFailed"
                >
                    {{ busy ? $t('batchLaunchRetrying') : `${$t('diagActionRetryFailed')} (${failedCount})` }}
                </button>
            </div>
        </div>
    </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { profileService } from '../services/profile.service';
import {
    buildBatchLaunchDisplayItems,
    buildLaunchDiagnosticText,
    buildLaunchFailureDisplayItem,
    mergeBatchLaunchReport
} from '../utils/batchLaunch';

const uiStore = useUIStore();
const profileStore = useProfileStore();
const settingsStore = useSettingsStore();

const translate = (key) => (window.t ? window.t(key) : key);

const expandedMap = ref({});

const isBatch = computed(() => uiStore.launchFailureMode === 'batch');
const busy = computed(() => Boolean(uiStore.launchFailureBusy));
const failedCount = computed(() => {
    const report = uiStore.launchFailureBatch;
    return report && Array.isArray(report.failedItems) ? report.failedItems.length : 0;
});

const singleProfile = computed(() => {
    const single = uiStore.launchFailureSingle;
    if (!single?.id) return null;
    return profileStore.profiles.find((profile) => profile.id === single.id) || null;
});

const singleItem = computed(() => {
    const single = uiStore.launchFailureSingle;
    if (!single) return null;
    return buildLaunchFailureDisplayItem({
        id: single.id,
        name: single.name,
        rawMessage: single.rawMessage,
        diagnostic: single.diagnostic
    }, singleProfile.value, translate);
});

const batchItems = computed(() => buildBatchLaunchDisplayItems(
    uiStore.launchFailureBatch,
    profileStore.profiles,
    translate
));

const displayItems = computed(() => {
    if (isBatch.value) return batchItems.value;
    return singleItem.value ? [singleItem.value] : [];
});

const modalTitle = computed(() => {
    if (!isBatch.value) return translate('diagModalTitle');
    const succeededCount = Array.isArray(uiStore.launchFailureBatch?.succeededIds) ? uiStore.launchFailureBatch.succeededIds.length : 0;
    return succeededCount > 0 ? translate('diagModalTitlePartial') : translate('diagModalTitleBatch');
});

const modalHint = computed(() => (isBatch.value ? translate('diagModalHintBatch') : translate('diagModalHintSingle')));

function detailKey(item) {
    return String(item?.id || 'single');
}

function isExpanded(item) {
    return Boolean(expandedMap.value[detailKey(item)]);
}

function toggleDetails(item) {
    const key = detailKey(item);
    expandedMap.value = {
        ...expandedMap.value,
        [key]: !expandedMap.value[key]
    };
}

function closeModal() {
    uiStore.closeLaunchFailureModal();
}

function handleEditProfile(item) {
    if (!item?.id) return;
    uiStore.closeLaunchFailureModal(true);
    uiStore.openEditModal(item.id);
}

function handleOpenAccount() {
    uiStore.closeLaunchFailureModal(true);
    uiStore.openCloudAccount();
}

function handleOpenKernelSettings() {
    uiStore.closeLaunchFailureModal(true);
    settingsStore.setTab('advanced');
    uiStore.openSettings();
}

async function retrySingle(allowIpDrift = false) {
    const single = uiStore.launchFailureSingle;
    if (!single?.id || busy.value) return;
    uiStore.setLaunchFailureBusy(true);
    try {
        const result = await profileStore.launchProfile(single.id, { allowIpDrift });
        if (result?.success) {
            uiStore.setLaunchFailureBusy(false);
            uiStore.closeLaunchFailureModal(true);
            return;
        }
        const profile = profileStore.profiles.find((item) => item.id === single.id);
        uiStore.updateSingleLaunchFailure({
            name: profile?.name || single.name,
            rawMessage: result?.message || '',
            diagnostic: result?.diagnostic || null
        });
        uiStore.setLaunchFailureBusy(false);
    } catch (error) {
        const rawMessage = error?.message || String(error);
        profileStore.recordLaunchFailure(single.id, { rawMessage, diagnostic: null });
        uiStore.updateSingleLaunchFailure({
            rawMessage,
            diagnostic: null
        });
        uiStore.setLaunchFailureBusy(false);
    }
}

async function retryFailed() {
    const report = uiStore.launchFailureBatch;
    if (!report || !Array.isArray(report.failedItems) || report.failedItems.length === 0 || busy.value) return;
    const retryIds = report.failedItems.map((item) => item.id);
    const nameById = new Map(profileStore.profiles.map((profile) => [profile.id, profile.name]));
    uiStore.setLaunchFailureBusy(true);
    uiStore.setProgressTask('batch');
    try {
        const results = await profileService.launchBatch(retryIds);
        const nextReport = mergeBatchLaunchReport(report, retryIds, results, nameById);
        nextReport.succeededIds.forEach((id) => profileStore.clearLaunchFailure(id));
        nextReport.failedItems.forEach((item) => {
            profileStore.recordLaunchFailure(item.id, {
                rawMessage: item.rawMessage,
                diagnostic: item.diagnostic || null
            });
        });
        await profileStore.loadProfiles();
        if (nextReport.failedItems.length === 0) {
            uiStore.setLaunchFailureBusy(false);
            uiStore.closeLaunchFailureModal(true);
            uiStore.showAlert({
                message: `${translate('batchLaunchRecoveredSummary')}: ${nextReport.totalCount}/${nextReport.totalCount} (${translate('batchLaunchRetriedSucceededLabel')}: ${nextReport.lastAttemptSucceeded})`,
                kind: 'success'
            });
        } else {
            uiStore.openBatchLaunchFailure(nextReport);
        }
    } catch (error) {
        uiStore.setLaunchFailureBusy(false);
        uiStore.showAlert({ message: error?.message || String(error), kind: 'error' });
    } finally {
        uiStore.setProgressTask('');
    }
}

async function copyDiagnostics(item = null) {
    const targets = item ? [item] : displayItems.value;
    if (targets.length === 0) return;
    const text = buildLaunchDiagnosticText(targets, translate);
    try {
        await navigator.clipboard.writeText(text);
        uiStore.showAlert({ message: translate('diagCopySuccess'), kind: 'success' });
    } catch {
        uiStore.showAlert({ message: translate('diagCopyFailed'), kind: 'error' });
    }
}

function handleKeydown(event) {
    if (event.key !== 'Escape') return;
    if (!uiStore.launchFailureModalVisible) return;
    if (uiStore.alertModalVisible) return;
    if (busy.value) return;
    event.preventDefault();
    event.stopPropagation();
    closeModal();
}

watch(() => uiStore.launchFailureModalVisible, (visible) => {
    if (!visible) expandedMap.value = {};
});

onMounted(() => {
    window.addEventListener('keydown', handleKeydown, true);
});

onUnmounted(() => {
    window.removeEventListener('keydown', handleKeydown, true);
});
</script>

<style scoped>
.launch-failure-overlay {
    z-index: 2400;
}

.launch-failure-modal {
    width: min(720px, calc(100vw - 32px));
    max-height: calc(100vh - var(--titlebar-height) - 32px);
    padding: 18px;
    gap: 12px;
}

.launch-failure-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 10px;
    margin-bottom: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-primary);
    border-bottom: 1px solid var(--border);
}

.launch-failure-heading {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.launch-failure-mark {
    width: 22px;
    height: 22px;
    flex: 0 0 22px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    font-weight: 700;
    color: var(--danger);
    background: var(--danger-soft);
    border-radius: 6px;
}

.launch-failure-summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}

.launch-summary-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    padding: 0 10px;
    font-size: 11.5px;
    color: var(--text-secondary);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 999px;
}

.launch-summary-pill.success {
    color: var(--success);
    background: var(--success-soft);
    border-color: var(--success-soft);
}

.launch-summary-pill.danger {
    color: var(--danger);
    background: var(--danger-soft);
    border-color: var(--danger-soft);
}

.launch-summary-num {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-weight: 600;
}

.launch-failure-hint {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--text-secondary);
}

.launch-failure-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-right: 2px;
}

.launch-failure-card {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 12px;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 10px;
}

.failure-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-width: 0;
}

.failure-identity {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex: 1 1 auto;
}

.failure-name {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-primary);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.failure-id {
    flex: 0 0 auto;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 11px;
    color: var(--text-muted);
}

.failure-category {
    flex: 0 0 auto;
    height: 22px;
    padding: 0 8px;
    display: inline-flex;
    align-items: center;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--warning);
    background: var(--warning-soft);
    border: 1px solid var(--warning-soft);
    border-radius: 999px;
    white-space: nowrap;
}

.failure-category.cat-proxy,
.failure-category.cat-missing,
.failure-category.cat-browser {
    color: var(--danger);
    background: var(--danger-soft);
    border-color: var(--danger-soft);
}

.failure-meta-grid {
    display: flex;
    flex-direction: column;
    gap: 5px;
}

.failure-meta-row {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    min-width: 0;
    font-size: 11.5px;
    line-height: 1.45;
}

.failure-label {
    flex: 0 0 68px;
    color: var(--text-muted);
    white-space: nowrap;
}

.failure-value {
    flex: 1 1 0;
    min-width: 0;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
    word-break: break-word;
}

.failure-value.mono {
    font-family: var(--font-mono);
    font-size: 11px;
}

.failure-value.reason {
    color: var(--danger);
    font-weight: 500;
}

.failure-card-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}

.failure-action {
    height: 26px;
    padding: 0 10px;
    font-size: 11px;
    white-space: nowrap;
}

.failure-details {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 9px;
    border-top: 1px solid var(--border);
}

.failure-detail-row {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    font-size: 11px;
    line-height: 1.45;
}

.failure-detail-block {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.failure-detail-pre {
    margin: 0;
    max-height: 160px;
    overflow: auto;
    padding: 9px 10px;
    font-family: var(--font-mono);
    font-size: 10.5px;
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: var(--text-secondary);
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: 8px;
}

.launch-failure-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 0;
    padding-top: 10px;
    border-top: 1px solid var(--border);
}

.failure-footer-button {
    height: 28px;
    padding: 0 12px;
    font-size: 11.5px;
}
</style>
