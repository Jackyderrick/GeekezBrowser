<template>
    <div class="app-shell">
        <Header />

        <div class="app-body">
            <Sidebar />

            <main class="workspace">
                <Toolbar />
                <OnboardingBanner />
                <ProfileList />
                <BatchActionBar
                    :selected-count="profileStore.selectedCount"
                    :is-running-any="batchRunningCount > 0"
                    :is-launching-any="batchLaunchingCount > 0"
                    :running-count="batchRunningCount"
                    :busy="batchBusy"
                    @clear="profileStore.clearSelection()"
                    @launch="handleBatchLaunch"
                    @stop="handleBatchStop"
                    @export-cookies="handleBatchExportCookies"
                    @delete="handleBatchDelete"
                />
            </main>
        </div>

        <CreateProfileModal :class="{ active: uiStore.addModalVisible }" />
        <EditProfileModal :class="{ active: uiStore.editModalVisible }" />
        <ProxyModal />
        <SettingsModal :class="{ active: uiStore.settingsModalVisible }" />
        <ExportModal :class="{ active: uiStore.exportModalVisible }" />
        <ExportSelectModal :class="{ active: uiStore.exportSelectModalVisible }" />
        <PasswordModal :class="{ active: uiStore.passwordModalVisible }" />
        <SubEditModal :class="{ active: uiStore.subEditModalVisible }" />
        <ConfirmModal :class="{ active: uiStore.confirmModalVisible }" />
        <AlertModal :class="{ active: uiStore.alertModalVisible }" />
        <ProgressModal :class="{ active: uiStore.progressModalVisible }" />
        <LaunchFailureModal />
        <CloudAccountModal :class="{ active: uiStore.cloudAccountModalVisible }" />
        <CookieImportModal :class="{ active: uiStore.cookieImportModalVisible }" />
        <FingerprintCheckModal :class="{ active: uiStore.fingerprintCheckModalVisible }" />
    </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import Header from './components/Header.vue';
import Sidebar from './components/Sidebar.vue';
import Toolbar from './components/Toolbar.vue';
import OnboardingBanner from './components/OnboardingBanner.vue';
import ProfileList from './components/ProfileList.vue';
import BatchActionBar from './components/BatchActionBar.vue';
import CreateProfileModal from './components/CreateProfileModal.vue';
import EditProfileModal from './components/EditProfileModal.vue';
import ProxyModal from './components/ProxyModal.vue';
import ExportModal from './components/ExportModal.vue';
import ExportSelectModal from './components/ExportSelectModal.vue';
import PasswordModal from './components/PasswordModal.vue';
import SubEditModal from './components/SubEditModal.vue';
import ConfirmModal from './components/ConfirmModal.vue';
import AlertModal from './components/AlertModal.vue';
import SettingsModal from './components/SettingsModal.vue';
import ProgressModal from './components/ProgressModal.vue';
import LaunchFailureModal from './components/LaunchFailureModal.vue';
import CloudAccountModal from './components/CloudAccountModal.vue';
import CookieImportModal from './components/CookieImportModal.vue';
import FingerprintCheckModal from './components/FingerprintCheckModal.vue';
import { profileService } from './services/profile.service';
import { ipcService } from './services/ipc.service';
import { useUIStore } from './store/useUIStore';
import { useProxyStore } from './store/useProxyStore';
import { useSettingsStore } from './store/useSettingsStore';
import { useProfileStore } from './store/useProfileStore';
import { useCloudAuthStore } from './store/useCloudAuthStore';
import { mergeBatchLaunchReport } from './utils/batchLaunch';

const uiStore = useUIStore();
const proxyStore = useProxyStore();
const settingsStore = useSettingsStore();
const profileStore = useProfileStore();
const cloudAuthStore = useCloudAuthStore();
const translate = (key) => (window.t ? window.t(key) : key);

const batchBusy = ref(false);
const batchRunningCount = computed(() => profileStore.selectedIds.filter(id => profileStore.isRunning(id)).length);
const batchLaunchingCount = computed(() => profileStore.selectedIds.filter(id => profileStore.isLaunching(id)).length);

let unsubscribeSync;
let unsubscribeCloudAuth;

onUnmounted(() => {
    unsubscribeSync?.();
    unsubscribeCloudAuth?.();
});

function applyProfileStatus({ id, status, cookieCount }) {
    const runningIndex = profileStore.runningIds.indexOf(id);
    const launchingIndex = profileStore.launchingIds.indexOf(id);

    if (status === 'launching') {
        if (launchingIndex === -1) profileStore.launchingIds.push(id);
        if (runningIndex !== -1) profileStore.runningIds.splice(runningIndex, 1);
        return;
    }

    if (status === 'running') {
        if (runningIndex === -1) profileStore.runningIds.push(id);
        if (launchingIndex !== -1) profileStore.launchingIds.splice(launchingIndex, 1);
        return;
    }

    if (status === 'stopped') {
        if (Number.isInteger(cookieCount)) {
            const profile = profileStore.profiles.find(item => item.id === id);
            if (profile) profile.cookieCount = cookieCount;
        }
        if (runningIndex !== -1) profileStore.runningIds.splice(runningIndex, 1);
        if (launchingIndex !== -1) profileStore.launchingIds.splice(launchingIndex, 1);
    }
}

onMounted(async () => {
    try {
        unsubscribeCloudAuth = cloudAuthStore.subscribeStateChanges();
        cloudAuthStore.refreshState().catch(() => { });
        unsubscribeSync = window.electronAPI?.onSyncSettingsApplied?.(async settings => {
            uiStore.setTheme(false);
            uiStore.setLanguage(settings.lang, false, settings.systemLanguage);
            await settingsStore.loadSettings();
            await proxyStore.loadSettings();
        });

        const saved = await ipcService.getSettings();
        settingsStore.loadSettings(saved);
        uiStore.setTheme(true);
        uiStore.setLanguage(saved?.lang || 'auto', !saved?.lang, saved?.systemLanguage);

        profileService.onStatusChange(applyProfileStatus);

        profileService.onRefreshProfiles(() => {
            profileStore.loadProfiles();
            proxyStore.loadSettings();
        });

        profileService.onApiLaunchProfile(async (id) => {
            try {
                await profileService.launch(id);
            } catch (error) {
                console.error('[App] API launch profile failed:', error);
            }
        });

        profileService.onLaunchProgress((payload) => {
            if (!payload) return;

            const visible = payload.visible !== false;
            uiStore.progressModalVisible = visible;

            if (!visible) {
                uiStore.progressPercent = 0;
                uiStore.progressMessage = '';
                uiStore.progressTitle = '';
                uiStore.progressTask = '';
                uiStore.progressWarn = '';
                uiStore.progressStep = 0;
                uiStore.progressTotalSteps = 0;
                uiStore.progressProfileName = '';
                return;
            }

            if (!uiStore.progressTask || uiStore.progressTask === 'launch') {
                uiStore.progressTask = 'launch';
            }
            uiStore.progressTitle = payload.title || 'Launching Profile';
            uiStore.progressMessage = payload.message || '...';
            uiStore.progressPercent = Number.isFinite(payload.percent) ? payload.percent : 0;
            uiStore.progressWarn = payload.warn || (window.t?.('launchingWarn') || 'Please wait while the environment is starting. Do not close the application.');
            uiStore.progressStep = Number.isFinite(payload.step) ? payload.step : 0;
            uiStore.progressTotalSteps = Number.isFinite(payload.totalSteps) ? payload.totalSteps : 0;
            uiStore.progressProfileName = payload.profileName || '';
        });
    } catch (error) {
        console.error('[App] Initialization failed:', error);
    }
});

function requireLogin() {
    if (cloudAuthStore.isLoggedIn) return true;
    uiStore.openCloudAccount();
    return false;
}

async function executeBatchLaunch(rawIds, previousReport = null) {
    if (batchBusy.value) return;
    if (!requireLogin()) return;
    const targetIds = Array.from(new Set((Array.isArray(rawIds) ? rawIds : []).filter(Boolean)));
    if (targetIds.length === 0) return;

    const nameById = new Map(profileStore.profiles.map(profile => [profile.id, profile.name]));
    batchBusy.value = true;
    uiStore.setProgressTask('batch');
    try {
        const results = await profileService.launchBatch(targetIds);
        const nextReport = mergeBatchLaunchReport(previousReport, targetIds, results, nameById);
        await profileStore.loadProfiles();
        if (nextReport.failedItems.length === 0) {
            if (previousReport) {
                uiStore.showAlert(`${translate('batchLaunchRecoveredSummary')}: ${nextReport.totalCount}/${nextReport.totalCount} (${translate('batchLaunchRetriedSucceededLabel')}: ${nextReport.lastAttemptSucceeded})`);
            } else {
                uiStore.showAlert(`${translate('batchLaunch')} OK: ${nextReport.totalCount}`);
            }
            return;
        }
        uiStore.openBatchLaunchFailure(nextReport);
    } catch (error) {
        uiStore.showAlert(error?.message || String(error));
    } finally {
        batchBusy.value = false;
        uiStore.setProgressTask('');
    }
}

async function handleBatchLaunch() {
    await executeBatchLaunch(profileStore.selectedIds, null);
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
</script>

<style scoped>
.app-shell {
    display: flex;
    flex-direction: column;
    height: 100vh;
    overflow: hidden;
    background: var(--canvas);
}

.app-body {
    flex: 1 1 auto;
    display: flex;
    min-height: 0;
    overflow: hidden;
    padding: 10px 12px 12px;
    gap: 12px;
    background: var(--canvas);
}

.workspace {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    padding: 0;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
    box-shadow: var(--shadow-card);
    overflow: hidden;
}
</style>
