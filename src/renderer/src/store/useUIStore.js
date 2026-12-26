import { defineStore } from 'pinia';
import { ref } from 'vue';
import { ipcService } from '../services/ipc.service';
import { resolveConfiguredLanguage, syncActiveLanguage } from '../utils/language';

export const useUIStore = defineStore('ui', () => {
    const addModalVisible = ref(false);
    const editModalVisible = ref(false);
    const proxyModalVisible = ref(false);
    const exportModalVisible = ref(false);
    const settingsModalVisible = ref(false);
    const alertModalVisible = ref(false);
    const confirmModalVisible = ref(false);
    const subEditModalVisible = ref(false);
    const passwordModalVisible = ref(false);
    const batchAddProxyModalVisible = ref(false);
    const exportSelectModalVisible = ref(false);
    const cloudAccountModalVisible = ref(false);
    const cookieImportModalVisible = ref(false);
    const cookieImportTargetProfile = ref(null);
    const fingerprintCheckModalVisible = ref(false);
    const fingerprintCheckTargetProfile = ref(null);
    const recycleBinModalVisible = ref(false);
    const batchImportModalVisible = ref(false);
    const accountVaultModalVisible = ref(false);
    const accountVaultTargetProfileId = ref('');
    const recycleBinCount = ref(0);
    const exportType = ref('all');

    const theme = ref('light');
    const storedLanguage = localStorage.getItem('geekez_lang');
    const lang = ref(resolveConfiguredLanguage(storedLanguage, navigator.language));
    syncActiveLanguage(lang.value);

    const alertMsg = ref('');
    const alertShowBtn = ref(true);
    const alertKind = ref('info');
    const alertTitle = ref('');
    const alertDetail = ref('');
    const confirmMsg = ref('');
    const confirmNotes = ref('');
    const confirmOkText = ref('');
    const confirmCancelText = ref('');

    const passwordTitle = ref('');
    const passwordValue = ref('');
    const passwordConfirmValue = ref('');
    const passwordShowConfirm = ref(false);

    const progressModalVisible = ref(false);
    const progressPercent = ref(0);
    const progressMessage = ref('');
    const progressTitle = ref('');
    const progressTask = ref('');
    const progressWarn = ref('');
    const progressStep = ref(0);
    const progressTotalSteps = ref(0);
    const progressProfileName = ref('');

    const launchFailureModalVisible = ref(false);
    const launchFailureMode = ref('single');
    const launchFailureSingle = ref(null);
    const launchFailureBatch = ref(null);
    const launchFailureBusy = ref(false);

    let confirmCallback = null;
    let confirmCancelCallback = null;
    let passwordCallback = null;

    const currentEditId = ref(null);
    const currentSubEdit = ref(null);

    const openAddModal = () => {
        addModalVisible.value = true;
    };
    const closeAddModal = () => { addModalVisible.value = false; };

    const openEditModal = (id) => {
        currentEditId.value = id;
        editModalVisible.value = true;
    };
    const closeEditModal = () => {
        currentEditId.value = null;
        editModalVisible.value = false;
    };

    const openExportModal = () => { exportModalVisible.value = true; };
    const closeExportModal = () => { exportModalVisible.value = false; };

    const openExportSelectModal = (type) => {
        exportType.value = type;
        exportSelectModalVisible.value = true;
        exportModalVisible.value = false;
    };
    const closeExportSelectModal = () => { exportSelectModalVisible.value = false; };

    const openProxyManager = () => { proxyModalVisible.value = true; };
    const closeProxyManager = () => { proxyModalVisible.value = false; };

    const openSettings = () => { settingsModalVisible.value = true; };
    const closeSettings = () => { settingsModalVisible.value = false; };

    const openCloudAccount = () => { cloudAccountModalVisible.value = true; };
    const closeCloudAccount = () => { cloudAccountModalVisible.value = false; };

    const openCookieImportModal = (profile) => {
        cookieImportTargetProfile.value = profile ? JSON.parse(JSON.stringify(profile)) : null;
        cookieImportModalVisible.value = true;
    };
    const closeCookieImportModal = () => {
        cookieImportTargetProfile.value = null;
        cookieImportModalVisible.value = false;
    };

    const openFingerprintCheckModal = (profile = null) => {
        fingerprintCheckTargetProfile.value = profile ? JSON.parse(JSON.stringify(profile)) : null;
        fingerprintCheckModalVisible.value = true;
    };
    const closeFingerprintCheckModal = () => {
        fingerprintCheckTargetProfile.value = null;
        fingerprintCheckModalVisible.value = false;
    };

    const openRecycleBinModal = () => { recycleBinModalVisible.value = true; };
    const closeRecycleBinModal = () => { recycleBinModalVisible.value = false; };

    const openBatchImportModal = () => { batchImportModalVisible.value = true; };
    const closeBatchImportModal = () => { batchImportModalVisible.value = false; };

    const openAccountVaultModal = (profileOrId) => {
        const profileId = String(typeof profileOrId === 'object' ? profileOrId?.id || '' : profileOrId || '').trim();
        if (!profileId) return;
        accountVaultTargetProfileId.value = profileId;
        accountVaultModalVisible.value = true;
    };
    const closeAccountVaultModal = () => {
        accountVaultModalVisible.value = false;
        accountVaultTargetProfileId.value = '';
    };

    const setRecycleBinCount = (count) => {
        const numeric = Number(count);
        recycleBinCount.value = Number.isFinite(numeric) && numeric > 0 ? Math.floor(numeric) : 0;
    };

    const refreshRecycleBinCount = async () => {
        try {
            const api = typeof window !== 'undefined' ? window.electronAPI : null;
            const result = api && typeof api.listRecycleBin === 'function'
                ? await api.listRecycleBin()
                : await ipcService.invoke('list-recycle-bin');
            if (result && result.success === false) return recycleBinCount.value;
            const entries = Array.isArray(result?.entries) ? result.entries : (Array.isArray(result) ? result : []);
            setRecycleBinCount(entries.length);
            return recycleBinCount.value;
        } catch {
            return recycleBinCount.value;
        }
    };

    const setTheme = (persist = true) => {
        theme.value = 'light';
        document.body.setAttribute('data-theme', 'light');
        localStorage.setItem('geekez_theme', 'light');
        ipcService.setTitleBarColor({ bg: '#FFFFFF', symbol: '#1D2129' });
        if (persist) ipcService.saveSettings({ theme: 'light' })
            .catch((error) => console.warn('[UIStore] Failed to persist theme:', error));
    };

    const setLanguage = (newLang, persist = true, systemLocale = navigator.language) => {
        if (!['cn', 'en', 'auto'].includes(newLang)) return;
        const effectiveLanguage = resolveConfiguredLanguage(newLang, systemLocale);
        lang.value = effectiveLanguage;
        syncActiveLanguage(effectiveLanguage);
        if (newLang === 'auto') localStorage.removeItem('geekez_lang');
        else localStorage.setItem('geekez_lang', newLang);
        if (persist) ipcService.saveSettings({ lang: newLang })
            .catch((error) => console.warn('[UIStore] Failed to persist language setting:', error));
    };
    const toggleLang = () => setLanguage(lang.value === 'cn' ? 'en' : 'cn');

    const resolveAlertKindFromMessage = (text) => {
        const value = String(text || '');
        if (/失败|错误|error|failed|failure|invalid|无效|无法|不能|cannot|denied|blocked|不可用|超时|timeout|exception|mismatch|not match/i.test(value)) return 'error';
        if (/成功|success|successful|已复制|已保存|保存成功|saved|copied|complete|完成|passed|已通过/i.test(value) && !/not|失败|error/i.test(value)) return 'success';
        if (/警告|注意|warning|warn|请勿|do not|caution/i.test(value)) return 'warning';
        return 'info';
    };

    const showAlert = (msgOrOptions, showBtn = true) => {
        if (msgOrOptions && typeof msgOrOptions === 'object' && !Array.isArray(msgOrOptions)) {
            const message = String(msgOrOptions.message ?? msgOrOptions.msg ?? '');
            alertMsg.value = message;
            alertKind.value = ['info', 'success', 'warning', 'error'].includes(msgOrOptions.kind)
                ? msgOrOptions.kind
                : resolveAlertKindFromMessage(message);
            alertTitle.value = String(msgOrOptions.title || '');
            alertDetail.value = String(msgOrOptions.detail || '');
            alertShowBtn.value = msgOrOptions.showBtn !== undefined ? Boolean(msgOrOptions.showBtn) : showBtn;
        } else {
            const message = String(msgOrOptions ?? '');
            alertMsg.value = message;
            alertKind.value = resolveAlertKindFromMessage(message);
            alertTitle.value = '';
            alertDetail.value = '';
            alertShowBtn.value = showBtn;
        }
        alertModalVisible.value = true;
    };

    const closeAlertModal = () => {
        alertModalVisible.value = false;
    };

    const setProgressTask = (task) => {
        progressTask.value = String(task || '');
    };

    const openProgressTask = (options = {}) => {
        progressTask.value = String(options.task || 'launch');
        progressTitle.value = String(options.title || '');
        progressWarn.value = String(options.warn || '');
        progressMessage.value = String(options.message || '');
        progressPercent.value = 0;
        progressStep.value = 0;
        progressTotalSteps.value = 0;
        progressProfileName.value = '';
        progressModalVisible.value = true;
    };

    const openSingleLaunchFailure = (profileOrId, failure = {}) => {
        const sourceProfile = profileOrId && typeof profileOrId === 'object' ? profileOrId : null;
        const id = String(sourceProfile?.id || (typeof profileOrId === 'string' ? profileOrId : '') || failure.profileId || '').trim();
        const name = String(sourceProfile?.name || failure.profileName || failure.name || '').trim();
        launchFailureMode.value = 'single';
        launchFailureSingle.value = {
            id,
            name,
            rawMessage: String(failure.rawMessage ?? failure.message ?? ''),
            diagnostic: failure.diagnostic || null
        };
        launchFailureBatch.value = null;
        launchFailureBusy.value = false;
        launchFailureModalVisible.value = true;
    };

    const updateSingleLaunchFailure = (failure = {}) => {
        if (!launchFailureSingle.value) return;
        launchFailureSingle.value = {
            ...launchFailureSingle.value,
            name: String(failure.name || failure.profileName || launchFailureSingle.value.name || '').trim(),
            rawMessage: String(failure.rawMessage ?? failure.message ?? ''),
            diagnostic: failure.diagnostic || null
        };
        launchFailureModalVisible.value = true;
    };

    const openBatchLaunchFailure = (report) => {
        launchFailureMode.value = 'batch';
        launchFailureBatch.value = report ? {
            ...report,
            succeededIds: Array.isArray(report.succeededIds) ? [...report.succeededIds] : [],
            failedItems: (Array.isArray(report.failedItems) ? report.failedItems : []).map((item) => ({ ...item }))
        } : null;
        launchFailureSingle.value = null;
        launchFailureBusy.value = false;
        launchFailureModalVisible.value = true;
    };

    const closeLaunchFailureModal = (force = false) => {
        if (launchFailureBusy.value && !force) return;
        launchFailureModalVisible.value = false;
        launchFailureSingle.value = null;
        launchFailureBatch.value = null;
        launchFailureBusy.value = false;
    };

    const setLaunchFailureBusy = (busy) => {
        launchFailureBusy.value = Boolean(busy);
    };

    const showConfirm = (msg, callback, notes = '', options = {}) => {
        confirmMsg.value = msg;
        confirmNotes.value = notes;
        confirmOkText.value = options.okText || '';
        confirmCancelText.value = options.cancelText || '';
        confirmCallback = callback;
        confirmCancelCallback = typeof options.onCancel === 'function' ? options.onCancel : null;
        confirmModalVisible.value = true;
    };

    const handleConfirm = (result) => {
        confirmModalVisible.value = false;
        if (result && confirmCallback) confirmCallback();
        if (!result && confirmCancelCallback) confirmCancelCallback();
        confirmCallback = null;
        confirmCancelCallback = null;
        confirmOkText.value = '';
        confirmCancelText.value = '';
    };

    const openPasswordModal = (title, showConfirm = true, callback = null) => {
        passwordTitle.value = title;
        passwordValue.value = '';
        passwordConfirmValue.value = '';
        passwordShowConfirm.value = showConfirm;
        passwordCallback = callback;
        passwordModalVisible.value = true;
    };

    const submitPassword = () => {
        if (passwordShowConfirm.value && passwordValue.value !== passwordConfirmValue.value) {
            showAlert(window.t ? window.t('passwordMismatch') : 'Passwords do not match');
            return;
        }
        if (passwordCallback) passwordCallback(passwordValue.value);
        passwordModalVisible.value = false;
        passwordCallback = null;
    };

    return {
        addModalVisible,
        editModalVisible,
        proxyModalVisible,
        exportModalVisible,
        settingsModalVisible,
        alertModalVisible,
        confirmModalVisible,
        subEditModalVisible,
        passwordModalVisible,
        batchAddProxyModalVisible,
        exportSelectModalVisible,
        cloudAccountModalVisible,
        cookieImportModalVisible,
        cookieImportTargetProfile,
        fingerprintCheckModalVisible,
        fingerprintCheckTargetProfile,
        recycleBinModalVisible,
        batchImportModalVisible,
        accountVaultModalVisible,
        accountVaultTargetProfileId,
        recycleBinCount,
        exportType,
        theme,
        lang,
        alertMsg,
        alertShowBtn,
        alertKind,
        alertTitle,
        alertDetail,
        confirmMsg,
        confirmNotes,
        confirmOkText,
        confirmCancelText,
        currentEditId,
        currentSubEdit,
        openAddModal,
        closeAddModal,
        openEditModal,
        closeEditModal,
        openExportModal,
        closeExportModal,
        openExportSelectModal,
        closeExportSelectModal,
        openProxyManager,
        closeProxyManager,
        openSettings,
        closeSettings,
        openCloudAccount,
        closeCloudAccount,
        openCookieImportModal,
        closeCookieImportModal,
        openFingerprintCheckModal,
        closeFingerprintCheckModal,
        openRecycleBinModal,
        closeRecycleBinModal,
        openBatchImportModal,
        closeBatchImportModal,
        openAccountVaultModal,
        closeAccountVaultModal,
        setRecycleBinCount,
        refreshRecycleBinCount,
        setTheme,
        setLanguage,
        toggleLang,
        closeAlertModal,
        setProgressTask,
        openProgressTask,
        openSingleLaunchFailure,
        updateSingleLaunchFailure,
        openBatchLaunchFailure,
        closeLaunchFailureModal,
        setLaunchFailureBusy,
        launchFailureModalVisible,
        launchFailureMode,
        launchFailureSingle,
        launchFailureBatch,
        launchFailureBusy,
        showAlert,
        showConfirm,
        handleConfirm,
        passwordTitle,
        passwordValue,
        passwordConfirmValue,
        passwordShowConfirm,
        progressModalVisible,
        progressPercent,
        progressMessage,
        progressTitle,
        progressTask,
        progressWarn,
        progressStep,
        progressTotalSteps,
        progressProfileName,
        openPasswordModal,
        submitPassword
    };
});
