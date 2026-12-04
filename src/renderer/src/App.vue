<template>
    <div class="app-shell">
        <Header />

        <div class="app-body">
            <Sidebar />

            <main class="workspace">
                <Toolbar />
                <ProfileList />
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
        <CloudAccountModal :class="{ active: uiStore.cloudAccountModalVisible }" />
        <CookieImportModal :class="{ active: uiStore.cookieImportModalVisible }" />
        <FingerprintCheckModal :class="{ active: uiStore.fingerprintCheckModalVisible }" />
    </div>
</template>

<script setup>
import { onMounted, onUnmounted } from 'vue';
import Header from './components/Header.vue';
import Sidebar from './components/Sidebar.vue';
import Toolbar from './components/Toolbar.vue';
import ProfileList from './components/ProfileList.vue';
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

const uiStore = useUIStore();
const proxyStore = useProxyStore();
const settingsStore = useSettingsStore();
const profileStore = useProfileStore();
const cloudAuthStore = useCloudAuthStore();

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
                uiStore.progressWarn = '';
                uiStore.progressStep = 0;
                uiStore.progressTotalSteps = 0;
                uiStore.progressProfileName = '';
                return;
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
