<template>
    <div class="workspace-toolbar">
        <div class="title-row">
            <div class="title-left">
                <h1 class="page-title">{{ $t('sidebarProfiles') }}</h1>
                <span class="total-pill">{{ profileStore.profiles.length }} {{ $t('profileCountUnit') }}</span>
            </div>
            <div class="title-stats">
                <span class="stat-dot"></span>
                <span>{{ $t('runningCount') }} {{ profileStore.runningIds.length }} {{ $t('deviceUnit') }}</span>
                <span class="stat-divider">/</span>
                <span>{{ $t('idleCount') }} {{ idleCount }} {{ $t('deviceUnit') }}</span>
            </div>
        </div>

        <div class="filter-card">
            <div class="filter-row">
                <div class="search-field">
                    <svg class="search-icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                        <circle cx="11" cy="11" r="7" />
                        <path d="m20 20-3.6-3.6" />
                    </svg>
                    <input
                        v-model="searchText"
                        type="text"
                        class="search-input"
                        :placeholder="$t('searchPlaceholder')"
                        @input="handleSearch"
                    >
                </div>

                <select v-model="selectedTag" class="tag-select">
                    <option value="">{{ tagSelectLabel }}</option>
                    <option v-for="tag in profileStore.availableTags" :key="tag" :value="tag">{{ tag }}</option>
                </select>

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
            </div>

            <div v-if="profileStore.selectedCount > 0" class="batch-bar">
                <div class="batch-info">
                    <span class="batch-count">{{ profileStore.selectedCount }}</span>
                    <span class="batch-text">{{ $t('batchSelected') }}</span>
                    <button class="batch-clear" @click="profileStore.clearSelection()">{{ $t('clearSelection') }}</button>
                </div>
                <div class="batch-actions">
                    <button class="primary" :disabled="batchBusy" @click="handleBatchLaunch">{{ $t('batchLaunch') }}</button>
                    <button class="outline" :disabled="batchBusy" @click="handleBatchStop">{{ $t('batchStop') }}</button>
                    <button class="outline" :disabled="batchBusy" @click="handleBatchExportCookies">{{ $t('batchExportCookies') }}</button>
                    <button class="danger" :disabled="batchBusy" @click="handleBatchDelete">{{ $t('batchDelete') }}</button>
                </div>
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
const transferMenuVisible = ref(false);
const batchBusy = ref(false);

const selectedTag = computed({
    get: () => profileStore.selectedTag,
    set: (value) => profileStore.setSelectedTag(value)
});

const viewMode = computed(() => (profileStore.viewMode === 'grid' ? 'grid' : 'list'));
const idleCount = computed(() => Math.max(0, profileStore.profiles.length - profileStore.runningIds.length));
const tagSelectLabel = computed(() => `${translate('allTags')} (${translate('totalGroups')} ${profileStore.availableTags.length} ${translate('groupUnit')})`);

function handleSearch() {
    profileStore.setSearchText(searchText.value);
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

function requireLogin() {
    if (cloudAuthStore.isLoggedIn) return true;
    uiStore.openCloudAccount();
    return false;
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

async function handleBatchLaunch() {
    if (batchBusy.value) return;
    const ids = [...profileStore.selectedIds];
    if (ids.length === 0) return;

    batchBusy.value = true;
    try {
        const results = await profileService.launchBatch(ids);
        const failedCount = results.filter(item => !item.success).length;
        await profileStore.loadProfiles();
        if (failedCount > 0) {
            uiStore.showAlert(`${translate('batchLaunch')} ${results.length - failedCount}/${results.length}, ${translate('msgUpdateFailed')} ${failedCount}`);
        } else {
            uiStore.showAlert(`${translate('batchLaunch')} OK: ${results.length}`);
        }
    } finally {
        batchBusy.value = false;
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
        link.download = `geekez-cookies-${Date.now()}.json`;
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

watch(() => profileStore.searchText, (value) => {
    if (value !== searchText.value) searchText.value = value;
});

onMounted(() => {
    document.addEventListener('pointerdown', handleDocumentPointerDown);
});

onUnmounted(() => {
    document.removeEventListener('pointerdown', handleDocumentPointerDown);
});
</script>

<style scoped>
.workspace-toolbar {
    flex: 0 0 auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-bottom: 12px;
}

.title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
}

.title-left {
    display: flex;
    align-items: center;
    gap: 10px;
}

.page-title {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--text-primary);
}

.total-pill {
    padding: 2px 8px;
    font-size: 11px;
    font-weight: 600;
    color: var(--accent);
    background: var(--accent-soft);
    border: 1px solid #D6E4FF;
    border-radius: 999px;
}

.title-stats {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    color: var(--text-muted);
}

.stat-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--success);
}

.stat-divider {
    color: #C9CDD4;
}

.filter-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 10px;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
    box-shadow: var(--shadow-card);
}

.filter-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: nowrap;
}

.search-field {
    position: relative;
    flex: 1 1 auto;
    min-width: 180px;
}

.search-icon {
    position: absolute;
    top: 50%;
    left: 9px;
    transform: translateY(-50%);
    color: var(--text-muted);
    pointer-events: none;
}

.search-input {
    height: 30px;
    margin: 0;
    padding-left: 30px;
    background: var(--canvas);
    border-color: transparent;
}

.search-input:hover {
    background: var(--surface-hover);
}

.search-input:focus {
    background: var(--card-bg);
    border-color: var(--accent);
}

.tag-select {
    width: 150px;
    flex: 0 0 150px;
    height: 30px;
    margin: 0;
    padding: 0 8px;
    font-size: 11.5px;
    background: var(--canvas);
    border-color: transparent;
    cursor: pointer;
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
}

.view-button:hover:not(:disabled) {
    color: var(--text-primary);
    background: transparent;
}

.view-button.active {
    color: var(--accent);
    background: var(--card-bg);
    box-shadow: 0 1px 2px rgba(29, 33, 41, 0.1);
}

.transfer-wrap {
    position: relative;
    flex: 0 0 auto;
}

.transfer-button {
    height: 30px;
    padding: 0 10px;
    font-size: 11.5px;
    font-weight: 500;
}

.transfer-menu {
    position: absolute;
    top: 36px;
    right: 0;
    z-index: 60;
    width: 248px;
    padding: 4px;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    box-shadow: var(--shadow-pop);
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

.batch-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 7px 10px;
    background: #F2F7FF;
    border: 1px solid #D6E4FF;
    border-radius: 8px;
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
    font-size: 11px;
    font-weight: 700;
    color: #FFFFFF;
    background: var(--accent);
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
</style>
