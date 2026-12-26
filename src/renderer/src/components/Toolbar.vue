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
                <div class="arrange-wrap">
                    <button class="outline toolbar-entry-button arrange-button" type="button" data-action="window-arrange-menu" :disabled="!hasRunningProfiles || arrangingWindows" :title="arrangeButtonTitle" @click.stop="toggleArrangeMenu">
                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
                            <rect x="3.5" y="4.5" width="7" height="6" rx="1" />
                            <rect x="13.5" y="4.5" width="7" height="6" rx="1" />
                            <rect x="3.5" y="13.5" width="7" height="6" rx="1" />
                            <rect x="13.5" y="13.5" width="7" height="6" rx="1" />
                        </svg>
                        <span>{{ arrangingWindows ? $t('windowGridArrangeBusy') : $t('windowGridMenuLabel') }}</span>
                        <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                            <path d="m6 9 6 6 6-6" />
                        </svg>
                    </button>
                    <div v-if="arrangeMenuVisible" class="transfer-menu arrange-menu" data-menu="window-arrange">
                        <button class="transfer-item" type="button" data-action="arrange-grid-auto" :disabled="arrangingWindows" @click="arrangeWindows({ mode: 'grid', cols: 'auto' })">
                            <span class="transfer-item-title">{{ $t('windowGridAutoGrid') }}</span>
                        </button>
                        <button class="transfer-item" type="button" data-action="arrange-grid-2" :disabled="arrangingWindows" @click="arrangeWindows({ mode: 'grid', cols: 2 })">
                            <span class="transfer-item-title">{{ $t('windowGridGrid2') }}</span>
                        </button>
                        <button class="transfer-item" type="button" data-action="arrange-grid-3" :disabled="arrangingWindows" @click="arrangeWindows({ mode: 'grid', cols: 3 })">
                            <span class="transfer-item-title">{{ $t('windowGridGrid3') }}</span>
                        </button>
                        <button class="transfer-item" type="button" data-action="arrange-cascade" :disabled="arrangingWindows" @click="arrangeWindows({ mode: 'cascade' })">
                            <span class="transfer-item-title">{{ $t('windowGridCascade') }}</span>
                        </button>
                        <label v-if="windowDisplays.length > 1" class="arrange-display-field">
                            <span class="arrange-display-label">{{ $t('windowGridTargetDisplay') }}</span>
                            <select v-model="selectedDisplayId" class="arrange-display-select" data-action="window-arrange-display" @click.stop>
                                <option v-for="(display, index) in windowDisplays" :key="display.id" :value="display.id">{{ displayLabel(display, index) }}</option>
                            </select>
                        </label>
                    </div>
                </div>
                <button v-if="profileStore.runningIds.length > 0" class="outline stop-all-button" type="button" data-action="stop-all-running" @click="handleStopAllRunning">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <rect x="6" y="6" width="12" height="12" rx="2" />
                    </svg>
                    <span>{{ $t('listUxStopAllRunning') }}</span>
                </button>
                <button class="outline toolbar-entry-button" type="button" data-action="open-recycle-bin" :title="$t('recycleBinTitle')" @click="openRecycleBinModal">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M3 6h18" />
                        <path d="M8 6V4h8v2" />
                        <path d="M19 6l-1 14H6L5 6" />
                    </svg>
                    <span>{{ $t('recycleBinToolbarLabel') }}</span>
                    <span v-if="uiStore.recycleBinCount > 0" class="recycle-count-badge" data-badge="recycle-bin-count">{{ uiStore.recycleBinCount }}</span>
                </button>
                <button class="outline toolbar-entry-button" type="button" data-action="open-batch-import" :title="$t('batchImportTitle')" @click="openBatchImportModal">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M12 3v12" />
                        <path d="m7 10 5 5 5-5" />
                        <path d="M4 19h16" />
                    </svg>
                    <span>{{ $t('batchImportToolbarAction') }}</span>
                </button>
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
                    :placeholder="$t('listUxSearchPlaceholder')"
                    @input="handleSearch"
                    @focus="searchFocused = true"
                    @blur="searchFocused = false"
                    @keydown.enter.prevent="handleSearchEnter"
                >
                <button v-if="searchText" class="search-clear" type="button" data-action="clear-search" :title="$t('clearSearchAction')" @click="clearSearch">
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                        <path d="M6.4 6.4l11.2 11.2" />
                        <path d="M17.6 6.4 6.4 17.6" />
                    </svg>
                </button>
                <span v-else class="search-kbd" aria-hidden="true">Ctrl K</span>
            </div>

            <div class="status-pills" role="group" :aria-label="$t('listUxStatusFilterLabel')">
                <button
                    v-for="option in statusOptions"
                    :key="option.value"
                    class="status-pill"
                    :class="{ active: profileStore.statusFilter === option.value }"
                    :data-status-filter="option.value"
                    type="button"
                    @click="profileStore.setStatusFilter(option.value)"
                >
                    <span class="status-pill-name">{{ option.label }}</span>
                    <span class="status-pill-count">{{ option.count }}</span>
                </button>
            </div>

            <label class="sort-field">
                <span class="sort-label">{{ $t('listUxSortLabel') }}</span>
                <select class="sort-select" data-action="sort-profiles" :value="profileStore.sortMode" @change="profileStore.setSortMode($event.target.value)">
                    <option v-for="option in sortOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                </select>
            </label>

            <span v-if="searchEnterHint" class="search-enter-hint" :class="{ empty: !searchEnterTarget }" data-hint="search-enter-launch">{{ searchEnterHint }}</span>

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
                        <button class="transfer-item" data-action="menu-batch-import" @click="openBatchImportModal">
                            <span class="transfer-item-title">{{ $t('batchImportToolbarAction') }}</span>
                            <span class="transfer-item-desc">{{ $t('batchImportToolbarDesc') }}</span>
                        </button>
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
    </div>

</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProxyStore } from '../store/useProxyStore';
import { useProfileStore } from '../store/useProfileStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { settingService } from '../services/setting.service';
import { profileService } from '../services/profile.service';

const uiStore = useUIStore();
const proxyStore = useProxyStore();
const profileStore = useProfileStore();
const cloudAuthStore = useCloudAuthStore();

const translate = (key) => (window.t ? window.t(key) : key);

const searchText = ref(profileStore.searchText);
const searchInputRef = ref(null);
const searchFocused = ref(false);
const transferMenuVisible = ref(false);
const refreshingProfiles = ref(false);
const arrangeMenuVisible = ref(false);
const arrangingWindows = ref(false);
const windowDisplays = ref([]);
const selectedDisplayId = ref(null);
const hasRunningProfiles = computed(() => profileStore.runningIds.length > 0);
const arrangeButtonTitle = computed(() => hasRunningProfiles.value ? translate('windowGridMenuTitle') : translate('windowGridNoRunning'));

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

const statusOptions = computed(() => {
    const total = profileStore.profiles.length;
    const running = profileStore.runningIds.length;
    const unbound = profileStore.profiles.filter(profile => !String(profile.proxyStr || '').trim()).length;
    return [
        { value: 'all', label: translate('listUxStatusAll'), count: total },
        { value: 'running', label: translate('listUxStatusRunning'), count: running },
        { value: 'idle', label: translate('listUxStatusIdle'), count: Math.max(0, total - running) },
        { value: 'unbound-proxy', label: translate('listUxStatusUnboundProxy'), count: unbound }
    ];
});

const sortOptions = computed(() => [
    { value: 'default', label: translate('listUxSortDefault') },
    { value: 'name', label: translate('listUxSortName') },
    { value: 'recent', label: translate('listUxSortRecent') },
    { value: 'running-first', label: translate('listUxSortRunningFirst') }
]);

const searchEnterTarget = computed(() => {
    if (!String(profileStore.searchText || '').trim()) return null;
    return profileStore.filteredProfiles[0] || null;
});

const searchEnterHint = computed(() => {
    if (!searchFocused.value) return '';
    if (!String(profileStore.searchText || '').trim()) return '';
    const target = searchEnterTarget.value;
    if (!target) return translate('listUxSearchEnterEmpty');
    return translate('listUxSearchEnterLaunch').replace('{name}', target.name || `#${String(target.id).slice(0, 8)}`);
});

function handleSearch() {
    profileStore.setSearchText(searchText.value);
}

function clearSearch() {
    searchText.value = '';
    profileStore.setSearchText('');
    searchInputRef.value?.focus();
}

async function handleSearchEnter(event) {
    if (event?.isComposing) return;
    if (!String(profileStore.searchText || '').trim()) return;
    const target = searchEnterTarget.value;
    if (!target) return;
    if (!requireLogin()) return;
    const result = await profileStore.launchProfile(target);
    if (result.success) return;
    uiStore.openSingleLaunchFailure(target, {
        rawMessage: result.message,
        diagnostic: result.diagnostic || null
    });
}

function handleStopAllRunning() {
    const runningTotal = profileStore.runningIds.length;
    if (runningTotal === 0) return;
    uiStore.showConfirm(translate('listUxStopAllConfirm').replace('{count}', String(runningTotal)), async () => {
        try {
            const result = await profileStore.stopAllRunningProfiles();
            uiStore.showAlert({
                message: translate('listUxStopAllDone').replace('{count}', String(result?.stoppedCount || 0)),
                kind: 'success'
            });
        } catch (error) {
            uiStore.showAlert({
                message: translate('listUxStopAllFailed').replace('{reason}', error?.message || String(error)),
                kind: 'error'
            });
        }
    });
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
    arrangeMenuVisible.value = false;
    transferMenuVisible.value = !transferMenuVisible.value;
}

function closeTransferMenu() {
    transferMenuVisible.value = false;
}

function closeArrangeMenu() {
    arrangeMenuVisible.value = false;
}

async function loadWindowDisplays() {
    const result = await profileService.getWindowDisplays();
    windowDisplays.value = Array.isArray(result?.displays) ? result.displays : [];
    const primaryDisplay = windowDisplays.value.find(display => display.primary) || windowDisplays.value[0];
    if (selectedDisplayId.value === null || !windowDisplays.value.some(display => String(display.id) === String(selectedDisplayId.value))) {
        selectedDisplayId.value = primaryDisplay ? primaryDisplay.id : null;
    }
}

function displayLabel(display, index) {
    const base = String(display?.label || '').trim() || translate('windowGridDisplayLabel').replace('{index}', String(index + 1));
    return display?.primary ? `${base} · ${translate('windowGridPrimaryTag')}` : base;
}

async function toggleArrangeMenu() {
    if (!hasRunningProfiles.value) return;
    transferMenuVisible.value = false;
    arrangeMenuVisible.value = !arrangeMenuVisible.value;
    if (arrangeMenuVisible.value) await loadWindowDisplays();
}

async function arrangeWindows(payload) {
    if (!hasRunningProfiles.value || arrangingWindows.value) return;
    arrangingWindows.value = true;
    try {
        const request = {
            ...payload,
            displayId: windowDisplays.value.length > 1 ? selectedDisplayId.value : undefined
        };
        const result = await profileStore.arrangeProfileWindows(request);
        closeArrangeMenu();
        if (!result?.success) {
            uiStore.showAlert({
                message: translate('windowGridArrangeFailed').replace('{reason}', result?.error || ''),
                kind: 'error'
            });
            return;
        }
        const count = Number(result.arrangedCount) || 0;
        const missing = Number(result.missingCount) || 0;
        const failed = Number(result.failedCount) || 0;
        let message = translate('windowGridArrangeDone').replace('{count}', String(count));
        let kind = 'success';
        if (failed > 0 && missing === 0) {
            message = translate('windowGridArrangeDoneFailed').replace('{count}', String(count)).replace('{failed}', String(failed));
            kind = count > 0 ? 'warning' : 'error';
        } else if (missing > 0 || failed > 0) {
            message = translate('windowGridArrangeDoneMissing').replace('{count}', String(count)).replace('{missing}', String(missing + failed));
            kind = count > 0 ? 'warning' : 'error';
        }
        uiStore.showAlert({ message, kind });
    } finally {
        arrangingWindows.value = false;
    }
}

function openExportModal() {
    closeTransferMenu();
    uiStore.exportModalVisible = true;
}

function openBatchImportModal() {
    closeTransferMenu();
    uiStore.openBatchImportModal();
}

function openRecycleBinModal() {
    closeTransferMenu();
    uiStore.openRecycleBinModal();
}

async function handleImportBackup() {
    closeTransferMenu();
    if (!requireLogin()) return;

    const filePath = await settingService.selectBackupFile();
    if (!filePath) return;

    uiStore.openPasswordModal(translate('inputBackupPassword'), false, async (password) => {
        uiStore.setProgressTask('import');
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
                uiStore.setProgressTask('');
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
            uiStore.setProgressTask('');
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

function handleDocumentPointerDown(event) {
    if (event.target?.closest?.('.transfer-wrap, .arrange-wrap')) return;
    closeTransferMenu();
    closeArrangeMenu();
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
        uiStore.recycleBinModalVisible,
        uiStore.batchImportModalVisible,
        uiStore.progressModalVisible,
        uiStore.launchFailureModalVisible
    ];
    return modalFlags.some(Boolean);
}

function hasActiveModal() {
    return hasOtherActiveModal();
}

function handleSearchShortcut(event) {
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
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
    flex: 0 1 auto;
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

.stop-all-button {
    height: 32px;
    padding: 0 11px;
    font-size: 11.5px;
    font-weight: 500;
    gap: 5px;
    white-space: nowrap;
}

.toolbar-entry-button {
    height: 32px;
    padding: 0 10px;
    font-size: 11.5px;
    font-weight: 500;
    gap: 5px;
    white-space: nowrap;
}

.recycle-count-badge {
    min-width: 17px;
    height: 16px;
    padding: 0 5px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 10px;
    font-weight: 600;
    color: var(--accent);
    background: var(--accent-soft);
    border-radius: 999px;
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
    flex-wrap: wrap;
}

.status-pills {
    display: flex;
    align-items: center;
    gap: 4px;
    flex: 0 1 auto;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
}

.status-pills::-webkit-scrollbar {
    display: none;
}

.status-pill {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding: 0 9px;
    font-size: 11px;
    font-weight: 500;
    color: var(--text-secondary);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 999px;
    white-space: nowrap;
    transition: background-color 0.16s var(--ease-smooth), border-color 0.16s var(--ease-smooth), color 0.16s var(--ease-smooth);
}

.status-pill:hover:not(:disabled) {
    color: var(--text-primary);
    background: var(--surface-hover);
    border-color: var(--border-strong);
}

.status-pill.active {
    color: var(--accent);
    font-weight: 600;
    background: var(--accent-soft);
    border-color: var(--accent-border);
}

.status-pill-count {
    min-width: 16px;
    height: 15px;
    padding: 0 4px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 9.5px;
    font-weight: 600;
    background: rgba(15, 23, 42, 0.05);
    border-radius: 8px;
}

.sort-field {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex: 0 0 auto;
    height: 28px;
    padding: 0 4px 0 9px;
    font-size: 11px;
    color: var(--text-muted);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 999px;
}

.sort-label {
    white-space: nowrap;
}

.sort-select {
    height: 22px;
    padding: 0 4px;
    font-size: 11px;
    font-weight: 500;
    color: var(--text-primary);
    background: transparent;
    border: none;
    border-radius: 999px;
    outline: none;
    cursor: pointer;
}

.search-enter-hint {
    flex: 0 1 auto;
    min-width: 0;
    height: 24px;
    padding: 0 9px;
    display: inline-flex;
    align-items: center;
    font-size: 10.5px;
    font-weight: 500;
    color: var(--accent);
    background: var(--accent-soft);
    border: 1px solid var(--accent-border);
    border-radius: 999px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.search-enter-hint.empty {
    color: var(--text-muted);
    background: #F3F5F8;
    border-color: var(--border);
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

.arrange-wrap {
    position: relative;
    flex: 0 0 auto;
}

.arrange-button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
}

.arrange-menu {
    width: 220px;
}

.arrange-display-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 10px 6px;
    margin-top: 4px;
    border-top: 1px solid var(--border);
}

.arrange-display-label {
    font-size: 10.5px;
    font-weight: 500;
    color: var(--text-muted);
}

.arrange-display-select {
    width: 100%;
    height: 28px;
    padding: 0 8px;
    font-size: 11.5px;
    color: var(--text-primary);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 6px;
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
