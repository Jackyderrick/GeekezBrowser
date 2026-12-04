<template>
    <div class="workspace-toolbar">
        <div class="title-row">
            <div class="title-left">
                <h1 class="page-title">{{ $t('sidebarProfiles') }}</h1>
                <p class="page-subtitle">{{ $t('workspaceSubtitle') }}</p>
            </div>
            <div class="title-actions">
                <div class="title-stats">
                    <span class="stat-item">
                        <span class="stat-dot running"></span>
                        <span>{{ $t('runningCount') }}</span>
                        <span class="stat-value">{{ profileStore.runningIds.length }}</span>
                        <span v-if="$t('deviceUnit')">{{ $t('deviceUnit') }}</span>
                    </span>
                    <span class="stat-divider">|</span>
                    <span class="stat-item">
                        <span class="stat-dot idle"></span>
                        <span>{{ $t('idleCount') }}</span>
                        <span class="stat-value">{{ idleCount }}</span>
                        <span v-if="$t('deviceUnit')">{{ $t('deviceUnit') }}</span>
                    </span>
                </div>
                <button class="primary create-cta" data-action="create-profile" @click="requestCreateProfile">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                        <path d="M12 5v14M5 12h14" />
                    </svg>
                    <span>{{ $t('newProfile') }}</span>
                </button>
            </div>
        </div>

        <div class="tag-tabs-row">
            <button class="tag-tab" data-tag-tab="" :class="{ active: selectedTag === '' }" @click="selectedTag = ''">
                <span class="tag-tab-name">{{ $t('allProfilesTab') }}</span>
                <span class="tag-tab-count">{{ tagSummary.totalCount }}</span>
            </button>
            <button class="tag-tab" data-tag-tab="__untagged__" :class="{ active: selectedTag === '__untagged__' }" @click="selectedTag = '__untagged__'">
                <span class="tag-tab-name">{{ $t('untaggedProfilesTab') }}</span>
                <span class="tag-tab-count">{{ tagSummary.untaggedCount }}</span>
            </button>
            <button
                v-for="tag in tagSummary.tags"
                :key="tag.name"
                class="tag-tab"
                :data-tag-tab="tag.name"
                :class="{ active: selectedTag === tag.name }"
                @click="selectedTag = tag.name"
            >
                <span class="tag-tab-name">{{ tag.name }}</span>
                <span class="tag-tab-count">{{ tag.count }}</span>
            </button>
        </div>

        <div class="filter-row">
            <div class="search-field">
                <svg class="search-icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                    <circle cx="11" cy="11" r="7" />
                    <path d="m20 20-3.6-3.6" />
                </svg>
                <input
                    ref="searchInputRef"
                    v-model="searchText"
                    type="text"
                    class="search-input"
                    :placeholder="$t('searchPlaceholder')"
                    @input="handleSearch"
                >
                <button v-if="searchText" class="search-clear" type="button" data-action="clear-search" :title="$t('clearSearchAction')" @click="clearSearch">
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                        <path d="M6.4 6.4l11.2 11.2" />
                        <path d="M17.6 6.4 6.4 17.6" />
                    </svg>
                </button>
                <span v-else class="search-kbd" aria-hidden="true">Ctrl K</span>
            </div>

            <div class="filter-actions">
                <div class="view-switch">
                    <button class="view-button" :class="{ active: viewMode === 'list' }" :title="$t('viewTable')" @click="setView('list')">
                        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                            <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
                        </svg>
                    </button>
                    <button class="view-button" :class="{ active: viewMode === 'grid' }" :title="$t('viewCard')" @click="setView('grid')">
                        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round">
                            <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
                            <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
                            <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
                            <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
                        </svg>
                    </button>
                </div>

                <div class="transfer-wrap">
                    <button class="transfer-button" @click.stop="toggleTransferMenu">
                        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M7 4v12M7 16l-3-3M7 16l3-3M17 20V8M17 8l-3 3M17 8l3 3" />
                        </svg>
                        <span>{{ $t('importExport') }}</span>
                        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                            <path d="m6 9 6 6 6-6" />
                        </svg>
                    </button>

                    <div v-if="transferMenuVisible" class="transfer-menu">
                        <button class="transfer-item" @click="handleImportBackup">
                            <span class="transfer-item-title">{{ $t('importBackup') }}</span>
                            <span class="transfer-item-desc">{{ $t('importBackupDesc') }}</span>
                        </button>
                        <button class="transfer-item" @click="handleImportYaml">
                            <span class="transfer-item-title">{{ $t('importYamlOption') }}</span>
                            <span class="transfer-item-desc">{{ $t('importYamlDesc') }}</span>
                        </button>
                        <button class="transfer-item" @click="openExportModal">
                            <span class="transfer-item-title">{{ $t('exportMenuTitle') }}</span>
                            <span class="transfer-item-desc">{{ $t('exportMenuDesc') }}</span>
                        </button>
                    </div>
                </div>

                <button class="refresh-button" type="button" data-action="refresh-profiles" :disabled="refreshingProfiles" :title="$t('refreshListAction')" @click="refreshProfiles">
                    <svg class="refresh-icon" :class="{ spinning: refreshingProfiles }" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M20 11a8 8 0 1 0-2.3 5.7" />
                        <path d="M20 4v7h-7" />
                    </svg>
                    <span>{{ $t('refreshListAction') }}</span>
                </button>
            </div>
        </div>

        <div v-if="profileStore.selectedCount > 0" class="batch-bar">
            <div class="batch-info">
                <span class="batch-count">{{ profileStore.selectedCount }}</span>
                <span class="batch-text">{{ $t('batchSelected') }}</span>
                <button class="batch-clear" @click="profileStore.clearSelection()">{{ $t('clearSelection') }}</button>
            </div>
            <div class="batch-actions">
                <button class="primary" data-action="batch-launch" :disabled="batchBusy" @click="handleBatchLaunch">{{ $t('batchLaunch') }}</button>
                <button class="outline" :disabled="batchBusy" @click="handleBatchStop">{{ $t('batchStop') }}</button>
                <button class="outline" :disabled="batchBusy" @click="handleBatchExportCookies">{{ $t('batchExportCookies') }}</button>
                <button class="soft-danger" :disabled="batchBusy" @click="handleBatchDelete">{{ $t('batchDelete') }}</button>
            </div>
        </div>
    </div>

    <teleport to="body">
        <div v-if="batchLaunchReport" id="batchLaunchResultModal" class="modal-overlay active batch-launch-overlay" @mousedown.self="closeBatchLaunchReport">
            <div class="modal-content batch-launch-modal">
                <div class="modal-header batch-launch-header">
                    <span>{{ batchLaunchTitle }}</span>
                    <button type="button" class="batch-modal-close" :disabled="batchBusy" @click="closeBatchLaunchReport">✕</button>
                </div>

                <div class="batch-launch-summary">
                    <span class="batch-summary-pill">
                        <span>{{ $t('batchLaunchTotalLabel') }}</span>
                        <span class="batch-summary-num">{{ batchLaunchReport.totalCount }}</span>
                    </span>
                    <span class="batch-summary-pill success">
                        <span>{{ $t('batchLaunchSucceededLabel') }}</span>
                        <span class="batch-summary-num">{{ batchLaunchReport.succeededIds.length }}</span>
                    </span>
                    <span class="batch-summary-pill danger">
                        <span>{{ $t('batchLaunchFailedLabel') }}</span>
                        <span class="batch-summary-num">{{ batchLaunchReport.failedItems.length }}</span>
                    </span>
                    <span v-if="batchLaunchReport.attemptCount > 1" class="batch-summary-pill">
                        <span>{{ $t('batchLaunchRetryCountLabel') }}</span>
                        <span class="batch-summary-num">{{ batchLaunchReport.attemptCount }}</span>
                    </span>
                </div>

                <p class="batch-launch-hint">{{ $t('batchLaunchRetryHint') }}</p>

                <div class="batch-launch-list">
                    <div v-for="item in batchLaunchDisplayItems" :key="item.id" class="batch-failure-item">
                        <div class="batch-failure-head">
                            <div class="batch-failure-identity">
                                <span class="batch-item-name" :title="item.name">{{ item.name }}</span>
                                <span class="batch-item-id">#{{ item.shortId }}</span>
                            </div>
                            <button
                                v-if="item.actionType"
                                type="button"
                                class="outline batch-item-action"
                                :data-item-action="item.actionType"
                                :disabled="batchBusy"
                                @click="handleBatchFailureAction(item)"
                            >
                                {{ item.actionLabel }}
                            </button>
                        </div>
                        <div class="batch-failure-row">
                            <span class="batch-failure-label">{{ $t('batchLaunchReasonLabel') }}</span>
                            <span class="batch-failure-text reason">{{ item.reason }}</span>
                        </div>
                        <div class="batch-failure-row">
                            <span class="batch-failure-label">{{ $t('batchLaunchNextStepLabel') }}</span>
                            <span class="batch-failure-text next-step">{{ item.nextStep }}</span>
                        </div>
                    </div>
                </div>

                <div class="modal-footer batch-launch-footer">
                    <button type="button" class="outline" data-action="close-batch-report" :disabled="batchBusy" @click="closeBatchLaunchReport">
                        {{ $t('btnClose') }}
                    </button>
                    <button
                        type="button"
                        class="primary"
                        data-action="retry-failed"
                        :disabled="batchBusy || batchLaunchReport.failedItems.length === 0"
                        @click="handleRetryFailedLaunches"
                    >
                        {{ batchBusy ? $t('batchLaunchRetrying') : `${$t('batchLaunchRetryFailed')} (${batchLaunchReport.failedItems.length})` }}
                    </button>
                </div>
            </div>
        </div>
    </teleport>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProxyStore } from '../store/useProxyStore';
import { useProfileStore } from '../store/useProfileStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { settingService } from '../services/setting.service';
import { profileService } from '../services/profile.service';
import { buildBatchLaunchDisplayItems, mergeBatchLaunchReport } from '../utils/batchLaunch';

const uiStore = useUIStore();
const proxyStore = useProxyStore();
const profileStore = useProfileStore();
const cloudAuthStore = useCloudAuthStore();
const settingsStore = useSettingsStore();

const translate = (key) => (window.t ? window.t(key) : key);

const searchText = ref(profileStore.searchText);
const searchInputRef = ref(null);
const transferMenuVisible = ref(false);
const batchBusy = ref(false);
const batchLaunchReport = ref(null);
const refreshingProfiles = ref(false);

const batchLaunchDisplayItems = computed(() =>
    buildBatchLaunchDisplayItems(batchLaunchReport.value, profileStore.profiles, translate)
);

const batchLaunchTitle = computed(() => {
    if (!batchLaunchReport.value) return '';
    return batchLaunchReport.value.succeededIds.length > 0
        ? translate('batchLaunchPartialTitle')
        : translate('batchLaunchFailedTitle');
});

const selectedTag = computed({
    get: () => profileStore.selectedTag,
    set: (value) => profileStore.setSelectedTag(value)
});

const viewMode = computed(() => (profileStore.viewMode === 'grid' ? 'grid' : 'list'));
const idleCount = computed(() => Math.max(0, profileStore.profiles.length - profileStore.runningIds.length));

const tagSummary = computed(() => {
    const counts = new Map();
    let untaggedCount = 0;
    const totalCount = profileStore.profiles.length;
    profileStore.profiles.forEach(profile => {
        const tags = (profile.tags || []).filter(Boolean);
        if (tags.length === 0) untaggedCount += 1;
        tags.forEach(tag => counts.set(tag, (counts.get(tag) || 0) + 1));
    });
    const tags = Array.from(counts, ([name, count]) => ({ name, count }))
        .sort((a, b) => a.name.localeCompare(b.name));
    return { totalCount, untaggedCount, tags };
});

const quotaLimit = computed(() => cloudAuthStore.maxProfiles || 0);

function handleSearch() {
    profileStore.setSearchText(searchText.value);
}

function clearSearch() {
    searchText.value = '';
    profileStore.setSearchText('');
    searchInputRef.value?.focus();
}

async function refreshProfiles() {
    if (refreshingProfiles.value) return;
    refreshingProfiles.value = true;
    try {
        await profileStore.loadProfiles();
    } finally {
        refreshingProfiles.value = false;
    }
}

function requireLogin() {
    if (cloudAuthStore.isLoggedIn) return true;
    uiStore.openCloudAccount();
    return false;
}

function requestCreateProfile() {
    if (!requireLogin()) return;
    const limit = quotaLimit.value;
    if (limit && profileStore.profiles.length >= limit) {
        uiStore.showConfirm(translate('cloudProfileLimit'), () => uiStore.openCloudAccount(), '', {
            okText: translate('cloudOpenAccount'),
            cancelText: translate('cancel')
        });
        return;
    }
    uiStore.openAddModal();
}

function setView(mode) {
    if (profileStore.viewMode === mode) return;
    profileStore.toggleViewMode();
}

function toggleTransferMenu() {
    transferMenuVisible.value = !transferMenuVisible.value;
}

function closeTransferMenu() {
    transferMenuVisible.value = false;
}

function openExportModal() {
    closeTransferMenu();
    uiStore.exportModalVisible = true;
}

async function handleImportBackup() {
    closeTransferMenu();
    if (!requireLogin()) return;

    const filePath = await settingService.selectBackupFile();
    if (!filePath) return;

    uiStore.openPasswordModal(translate('inputBackupPassword'), false, async (password) => {
        uiStore.progressTitle = translate('importingMsg');
        uiStore.progressWarn = translate('importingWarn');
        uiStore.progressPercent = 0;
        uiStore.progressMessage = 'Starting...';
        uiStore.progressModalVisible = true;

        const progressTimer = setInterval(async () => {
            try {
                const progress = await settingService.getImportProgress();
                if (!progress) return;
                uiStore.progressPercent = progress.percent || 0;
                uiStore.progressMessage = progress.message || '...';
            } catch { }
        }, 300);

        try {
            const result = await settingService.importFullBackup(filePath, password);
            clearInterval(progressTimer);
            uiStore.progressPercent = 100;
            uiStore.progressMessage = 'Finishing...';

            setTimeout(() => {
                uiStore.progressModalVisible = false;
                if (result && result.success) {
                    uiStore.showAlert(translate('importSuccess'));
                    setTimeout(() => location.reload(), 1500);
                } else if (result) {
                    uiStore.showAlert(`${translate('importError')}${result.message || ''}`);
                }
            }, 600);
        } catch (error) {
            clearInterval(progressTimer);
            uiStore.progressModalVisible = false;
            uiStore.showAlert(`${translate('importError')}${error.message || ''}`);
        }
    });
}

async function handleImportYaml() {
    closeTransferMenu();
    if (!requireLogin()) return;
    try {
        const result = await settingService.importData();
        if (result) {
            await proxyStore.loadSettings();
            await profileStore.loadProfiles();
            uiStore.showAlert(translate('msgImportSuccess'));
        }
    } catch (error) {
        uiStore.showAlert(`${translate('importError')}${error.message || ''}`);
    }
}

async function executeBatchLaunch(rawIds, previousReport = null) {
    if (batchBusy.value) return;
    if (!requireLogin()) return;
    const targetIds = Array.from(new Set((Array.isArray(rawIds) ? rawIds : []).filter(Boolean)));
    if (targetIds.length === 0) return;

    const nameById = new Map(profileStore.profiles.map(profile => [profile.id, profile.name]));
    batchBusy.value = true;
    try {
        const results = await profileService.launchBatch(targetIds);
        const nextReport = mergeBatchLaunchReport(previousReport, targetIds, results, nameById);
        await profileStore.loadProfiles();
        if (nextReport.failedItems.length === 0) {
            batchLaunchReport.value = null;
            if (previousReport) {
                uiStore.showAlert(`${translate('batchLaunchRecoveredSummary')}: ${nextReport.totalCount}/${nextReport.totalCount} (${translate('batchLaunchRetriedSucceededLabel')}: ${nextReport.lastAttemptSucceeded})`);
            } else {
                uiStore.showAlert(`${translate('batchLaunch')} OK: ${nextReport.totalCount}`);
            }
            return;
        }
        batchLaunchReport.value = nextReport;
    } catch (error) {
        uiStore.showAlert(error?.message || String(error));
    } finally {
        batchBusy.value = false;
    }
}

async function handleBatchLaunch() {
    await executeBatchLaunch(profileStore.selectedIds, null);
}

async function handleRetryFailedLaunches() {
    const currentReport = batchLaunchReport.value;
    if (!currentReport || currentReport.failedItems.length === 0) return;
    const retryIds = currentReport.failedItems.map(item => item.id);
    await executeBatchLaunch(retryIds, currentReport);
}

function closeBatchLaunchReport() {
    if (batchBusy.value) return;
    batchLaunchReport.value = null;
}

function handleBatchFailureAction(item) {
    if (batchBusy.value || !item?.actionType) return;
    if (item.actionType === 'open-account') {
        uiStore.openCloudAccount();
        return;
    }
    if (item.actionType === 'edit-profile') {
        uiStore.openEditModal(item.id);
        return;
    }
    if (item.actionType === 'open-kernel-settings') {
        settingsStore.setTab('advanced');
        uiStore.openSettings();
    }
}

async function handleBatchStop() {
    if (batchBusy.value) return;
    const ids = [...profileStore.selectedIds];
    if (ids.length === 0) return;

    batchBusy.value = true;
    try {
        const result = await profileService.stopBatch(ids);
        await profileStore.loadProfiles();
        uiStore.showAlert(`${translate('batchStop')} OK: ${result?.stoppedCount || 0}`);
    } catch (error) {
        uiStore.showAlert(`${translate('msgUpdateFailed')} ${error.message || error}`);
    } finally {
        batchBusy.value = false;
    }
}

async function handleBatchExportCookies() {
    if (batchBusy.value) return;
    const ids = [...profileStore.selectedIds];
    if (ids.length === 0) return;

    batchBusy.value = true;
    try {
        const bundle = {};
        for (const id of ids) {
            const result = await profileService.exportCookies(id, 'json');
            const parsed = JSON.parse(result?.content || '[]');
            bundle[id] = Array.isArray(parsed) ? parsed : [];
        }
        const content = JSON.stringify(bundle, null, 2);
        const blobUrl = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = `waimao-cookies-${Date.now()}.json`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(blobUrl);
        uiStore.showAlert(translate('cookieExportSuccess'));
    } catch (error) {
        uiStore.showAlert(`${translate('cookieExportFailed')} ${error.message || error}`);
    } finally {
        batchBusy.value = false;
    }
}

function handleBatchDelete() {
    const ids = [...profileStore.selectedIds];
    if (ids.length === 0) return;
    uiStore.showConfirm(`${translate('batchDeleteConfirm')} (${ids.length})`, async () => {
        const results = await profileService.deleteBatch(ids);
        const failedCount = results.filter(item => !item.success).length;
        await profileStore.loadProfiles();
        profileStore.clearSelection();
        if (failedCount > 0) {
            uiStore.showAlert(`${translate('batchDelete')} ${results.length - failedCount}/${results.length}, ${translate('msgUpdateFailed')} ${failedCount}`);
        } else {
            uiStore.showAlert(`${translate('batchDelete')} OK: ${results.length}`);
        }
    });
}

function handleDocumentPointerDown(event) {
    if (event.target?.closest?.('.transfer-wrap')) return;
    closeTransferMenu();
}

function hasOtherActiveModal() {
    const modalFlags = [
        uiStore.addModalVisible,
        uiStore.editModalVisible,
        uiStore.proxyModalVisible,
        uiStore.exportModalVisible,
        uiStore.settingsModalVisible,
        uiStore.alertModalVisible,
        uiStore.confirmModalVisible,
        uiStore.subEditModalVisible,
        uiStore.passwordModalVisible,
        uiStore.batchAddProxyModalVisible,
        uiStore.exportSelectModalVisible,
        uiStore.cloudAccountModalVisible,
        uiStore.cookieImportModalVisible,
        uiStore.fingerprintCheckModalVisible,
        uiStore.progressModalVisible
    ];
    return modalFlags.some(Boolean);
}

function hasActiveModal() {
    return hasOtherActiveModal() || Boolean(batchLaunchReport.value);
}

function handleSearchShortcut(event) {
    if (event.key === 'Escape' && batchLaunchReport.value && !batchBusy.value && !hasOtherActiveModal()) {
        closeBatchLaunchReport();
        return;
    }
    if (!event.ctrlKey && !event.metaKey) return;
    if (String(event.key || '').toLowerCase() !== 'k') return;
    if (hasActiveModal()) return;
    event.preventDefault();
    searchInputRef.value?.focus();
    searchInputRef.value?.select();
}

watch(() => profileStore.searchText, (value) => {
    if (value !== searchText.value) searchText.value = value;
});

onMounted(() => {
    document.addEventListener('pointerdown', handleDocumentPointerDown);
    window.addEventListener('keydown', handleSearchShortcut);
});

onUnmounted(() => {
    document.removeEventListener('pointerdown', handleDocumentPointerDown);
    window.removeEventListener('keydown', handleSearchShortcut);
});
</script>

<style scoped>
.workspace-toolbar {
    flex: 0 0 auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px 20px 12px;
}

.title-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
}

.title-left {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
}

.page-title {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--text-primary);
}

.page-subtitle {
    margin: 0;
    font-size: 11.5px;
    color: var(--text-muted);
}

.title-actions {
    display: flex;
    align-items: center;
    gap: 10px;
    flex: 0 0 auto;
}

.title-stats {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 4px 12px;
    font-size: 11.5px;
    color: var(--text-secondary);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 999px;
}

.stat-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
}

.stat-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
}

.stat-dot.running {
    background: #12B76A;
}

.stat-dot.idle {
    background: #86909C;
}

.stat-value {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    color: var(--text-primary);
}

.stat-divider {
    color: #D3D9E4;
}

.create-cta {
    height: 32px;
    padding: 0 14px;
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
}

.tag-tabs-row {
    display: flex;
    align-items: center;
    gap: 6px;
    overflow-x: auto;
    padding-bottom: 2px;
    scrollbar-width: none;
}

.tag-tabs-row::-webkit-scrollbar {
    display: none;
}

.tag-tab {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 11px;
    font-size: 11.5px;
    font-weight: 500;
    color: var(--text-secondary);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 999px;
    white-space: nowrap;
    transition: background-color 0.18s var(--ease-smooth), border-color 0.18s var(--ease-smooth), color 0.18s var(--ease-smooth), transform 0.14s var(--ease-smooth);
}

.tag-tab:active:not(:disabled) {
    transform: scale(0.96);
}

.tag-tab:hover:not(:disabled) {
    color: var(--text-primary);
    background: var(--surface-hover);
    border-color: var(--border-strong);
}

.tag-tab.active {
    color: var(--accent);
    font-weight: 600;
    background: var(--accent-soft);
    border-color: var(--accent-border);
}

.tag-tab-count {
    min-width: 18px;
    height: 16px;
    padding: 0 5px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 10px;
    font-weight: 600;
    color: inherit;
    background: rgba(15, 23, 42, 0.05);
    border-radius: 8px;
}

.filter-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: nowrap;
}

.search-field {
    position: relative;
    width: min(320px, 100%);
    flex: 0 1 320px;
    min-width: 180px;
    border-radius: 999px;
    transition: border-color 0.18s var(--ease-smooth), box-shadow 0.18s var(--ease-smooth), background-color 0.18s var(--ease-smooth);
}

.search-field:focus-within {
    box-shadow: 0 0 0 3px rgba(36, 104, 242, 0.1);
}

.search-icon {
    position: absolute;
    top: 50%;
    left: 9px;
    transform: translateY(-50%);
    color: var(--text-muted);
    pointer-events: none;
}

.search-field .search-input[type="text"] {
    height: 32px;
    margin: 0;
    padding: 0 34px 0 30px;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 999px;
}

.search-field .search-input[type="text"]:hover {
    background: #FFFFFF;
    border-color: var(--border-strong);
}

.search-field .search-input[type="text"]:focus {
    background: var(--card-bg);
    border-color: var(--accent);
}

.search-kbd {
    position: absolute;
    top: 50%;
    right: 8px;
    transform: translateY(-50%);
    padding: 1px 5px;
    font-family: var(--font-mono);
    font-size: 10px;
    font-weight: 500;
    color: var(--text-muted);
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: 4px;
    pointer-events: none;
}

.search-clear {
    position: absolute;
    top: 50%;
    right: 7px;
    width: 20px;
    height: 20px;
    padding: 0;
    transform: translateY(-50%);
    color: var(--text-muted);
    background: transparent;
    border: none;
    border-radius: 50%;
    transition: color 0.18s var(--ease-smooth), background-color 0.18s var(--ease-smooth), opacity 0.18s var(--ease-smooth), transform 0.14s var(--ease-smooth);
}

.search-clear:active:not(:disabled) {
    opacity: 0.7;
    transform: translateY(-50%) scale(0.9);
}

.search-clear:hover:not(:disabled) {
    color: var(--text-primary);
    background: #E9ECF2;
    border: none;
}

.filter-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
    flex: 0 0 auto;
}

.view-switch {
    display: inline-flex;
    flex: 0 0 auto;
    padding: 2px;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 7px;
}

.view-button {
    width: 26px;
    height: 24px;
    padding: 0;
    color: var(--text-muted);
    background: transparent;
    border: none;
    border-radius: 5px;
    transition: background-color 0.18s var(--ease-smooth), color 0.18s var(--ease-smooth), box-shadow 0.18s var(--ease-smooth), transform 0.14s var(--ease-smooth);
}

.view-button:active:not(:disabled) {
    transform: scale(0.96);
}

.view-button:hover:not(:disabled) {
    color: var(--text-primary);
    background: transparent;
}

.view-button.active {
    color: var(--accent);
    background: var(--card-bg);
    box-shadow: 0 1px 2px rgba(24, 29, 38, 0.1);
}

.transfer-wrap {
    position: relative;
    flex: 0 0 auto;
}

.transfer-button {
    height: 32px;
    padding: 0 10px;
    font-size: 11.5px;
    font-weight: 500;
    transition: background-color 0.18s var(--ease-smooth), border-color 0.18s var(--ease-smooth), color 0.18s var(--ease-smooth), box-shadow 0.18s var(--ease-smooth), transform 0.14s var(--ease-smooth);
}

.transfer-button:active:not(:disabled) {
    transform: scale(0.96);
}

.transfer-menu {
    position: absolute;
    top: 38px;
    right: 0;
    z-index: 60;
    width: 248px;
    padding: 4px;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    box-shadow: var(--shadow-pop);
    animation: transferMenuDropIn 150ms var(--ease-smooth) both;
}

@keyframes transferMenuDropIn {
    from {
        opacity: 0;
        transform: translateY(-6px) scale(0.98);
    }

    to {
        opacity: 1;
        transform: translateY(0) scale(1);
    }
}

.transfer-item {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    width: 100%;
    height: auto;
    padding: 8px 10px;
    text-align: left;
    background: transparent;
    border: none;
    border-radius: 6px;
}

.transfer-item:hover:not(:disabled) {
    background: var(--accent-soft);
    border: none;
}

.transfer-item-title {
    font-size: 12px;
    font-weight: 500;
    color: var(--text-primary);
}

.transfer-item-desc {
    font-size: 10.5px;
    font-weight: 400;
    color: var(--text-muted);
}

.refresh-button {
    height: 32px;
    padding: 0 11px;
    font-size: 11.5px;
    font-weight: 500;
    gap: 6px;
    transition: background-color 0.18s var(--ease-smooth), border-color 0.18s var(--ease-smooth), color 0.18s var(--ease-smooth), box-shadow 0.18s var(--ease-smooth), transform 0.14s var(--ease-smooth);
}

.refresh-button:active:not(:disabled) {
    transform: scale(0.96);
}

.refresh-icon {
    flex: 0 0 auto;
    transition: transform 0.4s ease;
}

.refresh-icon.spinning {
    animation: refresh-spin 0.9s linear infinite;
}

@keyframes refresh-spin {
    from {
        transform: rotate(0deg);
    }
    to {
        transform: rotate(360deg);
    }
}

.batch-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 7px 10px;
    background: #F2F7FF;
    border: 1px solid #D6E4FF;
    border-radius: 8px;
    animation: batchBarSlideIn 170ms var(--ease-smooth) both;
}

@keyframes batchBarSlideIn {
    from {
        opacity: 0;
        transform: translateY(-4px);
    }

    to {
        opacity: 1;
        transform: translateY(0);
    }
}

.batch-info {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.batch-count {
    width: 20px;
    height: 20px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 11px;
    font-weight: 700;
    color: #FFFFFF;
    background: #2468F2;
    border-radius: 5px;
}

.batch-text {
    font-size: 12px;
    font-weight: 600;
    color: #10337A;
    white-space: nowrap;
}

.batch-clear {
    height: 22px;
    padding: 0 6px;
    font-size: 11px;
    color: var(--accent);
    background: transparent;
    border: none;
}

.batch-clear:hover:not(:disabled) {
    background: #E2ECFF;
    border: none;
}

.batch-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: nowrap;
}

.batch-actions button {
    height: 26px;
    padding: 0 10px;
    font-size: 11.5px;
    white-space: nowrap;
}

.batch-launch-overlay {
    z-index: 980;
}

.batch-launch-modal {
    width: min(640px, calc(100vw - 32px));
    max-height: calc(100vh - var(--titlebar-height) - 32px);
    padding: 18px;
    gap: 12px;
}

.batch-launch-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 10px;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-primary);
    border-bottom: 1px solid var(--border);
}

.batch-modal-close {
    width: 28px;
    height: 28px;
    padding: 0;
    border-radius: 6px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--text-muted);
    font-size: 13px;
}

.batch-modal-close:hover:not(:disabled) {
    color: var(--text-primary);
    background: var(--surface-hover);
    border-color: var(--border);
}

.batch-launch-summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}

.batch-summary-pill {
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

.batch-summary-pill.success {
    color: var(--success);
    background: var(--success-soft);
    border-color: #ABEFC6;
}

.batch-summary-pill.danger {
    color: var(--danger);
    background: var(--danger-soft);
    border-color: #FECDCA;
}

.batch-summary-num {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-weight: 600;
}

.batch-launch-hint {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--text-secondary);
}

.batch-launch-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-right: 2px;
}

.batch-failure-item {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 11px 12px;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 8px;
}

.batch-failure-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-width: 0;
}

.batch-failure-identity {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex: 1 1 auto;
}

.batch-item-name {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-primary);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.batch-item-id {
    flex: 0 0 auto;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 11px;
    color: var(--text-muted);
}

.batch-item-action {
    flex: 0 0 auto;
    height: 24px;
    padding: 0 9px;
    font-size: 11px;
}

.batch-failure-row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    min-width: 0;
    font-size: 11.5px;
    line-height: 1.45;
}

.batch-failure-label {
    flex: 0 0 56px;
    color: var(--text-muted);
    white-space: nowrap;
}

.batch-failure-text {
    flex: 1 1 0;
    min-width: 0;
    overflow-wrap: anywhere;
    word-break: break-word;
}

.batch-failure-text.reason {
    color: var(--danger);
    font-weight: 500;
}

.batch-failure-text.next-step {
    color: var(--text-secondary);
}

.batch-launch-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 10px;
    border-top: 1px solid var(--border);
}
</style>
