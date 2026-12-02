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
    const exportType = ref('all');

    const theme = ref('light');
    const storedLanguage = localStorage.getItem('geekez_lang');
    const lang = ref(resolveConfiguredLanguage(storedLanguage, navigator.language));
    syncActiveLanguage(lang.value);

    const alertMsg = ref('');
    const alertShowBtn = ref(true);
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
    const progressWarn = ref('');
    const progressStep = ref(0);
    const progressTotalSteps = ref(0);
    const progressProfileName = ref('');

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

    const showAlert = (msg, showBtn = true) => {
        alertMsg.value = msg;
        alertShowBtn.value = showBtn;
        alertModalVisible.value = true;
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
        exportType,
        theme,
        lang,
        alertMsg,
        alertShowBtn,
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
        setTheme,
        setLanguage,
        toggleLang,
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
        progressWarn,
        progressStep,
        progressTotalSteps,
        progressProfileName,
        openPasswordModal,
        submitPassword
    };
});
