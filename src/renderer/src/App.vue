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
                    @delete="handleBatchDelete"
                />
            </main>
        </div>

        <CreateProfileModal :class="{ active: uiStore.addModalVisible }" />
        <EditProfileModal :class="{ active: uiStore.editModalVisible }" />
        <ProxyModal />
        <ProxyShopModal v-if="uiStore.proxyShopVisible" />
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
        <RecycleBinModal
            :visible="uiStore.recycleBinModalVisible"
            @update:visible="(value) => { if (!value) uiStore.closeRecycleBinModal(); }"
            @restored="handleRecycleRestored"
            @changed="uiStore.refreshRecycleBinCount()"
            @count-change="uiStore.setRecycleBinCount($event)"
            @guard-blocked="handleRecycleGuardBlocked"
        />
        <BatchImportProfilesModal
            :visible="uiStore.batchImportModalVisible"
            @update:visible="(value) => { if (!value) uiStore.closeBatchImportModal(); }"
            @imported="handleBatchImported"
        />
        <AccountVaultModal :class="{ active: uiStore.accountVaultModalVisible }" />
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
import ProxyShopModal from './components/ProxyShopModal.vue';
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
import RecycleBinModal from './components/RecycleBinModal.vue';
import BatchImportProfilesModal from './components/BatchImportProfilesModal.vue';
import AccountVaultModal from './components/AccountVaultModal.vue';
import { profileService } from './services/profile.service';
import { ipcService } from './services/ipc.service';
import { useUIStore } from './store/useUIStore';
import { useProxyStore } from './store/useProxyStore';
import { useSettingsStore } from './store/useSettingsStore';
import { useProfileStore } from './store/useProfileStore';
import { useCloudAuthStore } from './store/useCloudAuthStore';
import { mergeBatchLaunchReport } from './utils/batchLaunch';
import { resolveQuotaPrompt, promptCloudGuard } from './utils/cloudGuard';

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
        uiStore.refreshRecycleBinCount().catch(() => { });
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
            uiStore.refreshRecycleBinCount().catch(() => { });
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
        nextReport.succeededIds.forEach(id => profileStore.clearLaunchFailure(id));
        nextReport.failedItems.forEach(item => {
            profileStore.recordLaunchFailure(item.id, {
                rawMessage: item.rawMessage,
                diagnostic: item.diagnostic || null
            });
        });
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

function handleBatchDelete() {
    const ids = [...profileStore.selectedIds];
    if (ids.length === 0) return;
    uiStore.showConfirm(`${translate('batchDeleteConfirm')} (${ids.length})`, async () => {
        const results = await profileService.deleteBatch(ids);
        const failedItems = results.filter(item => !item.success);
        const succeededCount = results.length - failedItems.length;
        await profileStore.loadProfiles();
        await uiStore.refreshRecycleBinCount();
        profileStore.clearSelection();
        if (failedItems.length > 0) {
            const hasRunning = failedItems.some(item => item.code === 'PROFILE_RUNNING');
            const detail = hasRunning ? translate('recycleBinProfileRunning') : '';
            uiStore.showAlert({
                kind: 'error',
                message: `${translate('batchDelete')} ${succeededCount}/${results.length}, ${translate('msgUpdateFailed')} ${failedItems.length}`,
                detail
            });
        } else {
            uiStore.showAlert({
                kind: 'success',
                message: translate('recycleBinBatchMovedNotice')
                    .replace('{count}', String(succeededCount))
                    .replace('{days}', '30')
            });
        }
    });
}

async function handleRecycleRestored() {
    await profileStore.loadProfiles();
    await uiStore.refreshRecycleBinCount();
}

async function handleBatchImported() {
    await profileStore.loadProfiles();
}

async function handleRecycleGuardBlocked(result) {
    const code = String(result?.code || '');
    if (!code) return;
    await cloudAuthStore.loadPlans().catch(() => { });
    const quotaPrompt = resolveQuotaPrompt({
        code,
        rawMessage: result?.message || code,
        currentProfiles: result?.currentProfiles ?? profileStore.profiles.length,
        maxProfiles: result?.maxProfiles ?? cloudAuthStore.maxProfiles ?? 0,
        additionalCount: 1,
        planOffers: cloudAuthStore.offers || [],
        currentPlanId: cloudAuthStore.state?.entitlement?.planId || ''
    });
    const guardResult = quotaPrompt.guardResult || { code, message: quotaPrompt.message || result?.message || code };
    let promptMessage = quotaPrompt.summaryText || guardResult.message;
    if (quotaPrompt.recommendedOffer) {
        const recommendedText = translate('quotaUxRecommendedOffer')
            .replace('{plan}', String(quotaPrompt.recommendedOffer.name || ''))
            .replace('{target}', String(quotaPrompt.recommendedOffer.maxProfiles || ''));
        promptMessage = `${promptMessage}\n${recommendedText}`;
    }
    promptCloudGuard(uiStore, guardResult, {
        message: promptMessage,
        openAccount: () => {
            uiStore.closeRecycleBinModal();
            if (code === 'PROFILE_LIMIT_EXCEEDED') {
                cloudAuthStore.requestAccountModalTab('upgrade', quotaPrompt.recommendedOffer?.id || '');
            }
            uiStore.openCloudAccount();
        },
        onRefresh: () => {
            cloudAuthStore.refreshState().catch(() => { });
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
