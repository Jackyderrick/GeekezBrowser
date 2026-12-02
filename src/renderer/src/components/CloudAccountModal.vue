<template>
    <div id="cloudAccountModal" class="modal-overlay cloud-overlay" :class="{ active: uiStore.cloudAccountModalVisible }" @mousedown.self="close">
        <div class="cloud-card">
            <header class="cloud-card-header">
                <div class="cloud-brand">
                    <span class="cloud-brand-mark">
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M12 3.6c-4.6 0-8.4 3.8-8.4 8.4v2.2" />
                            <path d="M20.4 12c0-4.6-3.8-8.4-8.4-8.4" />
                            <path d="M12 6.6c-3 0-5.4 2.4-5.4 5.4v3.6" />
                            <path d="M17.4 12c0-3-2.4-5.4-5.4-5.4" />
                            <path d="M9.6 12c0-1.3 1.1-2.4 2.4-2.4s2.4 1.1 2.4 2.4v4.6" />
                            <path d="M12 12.2v6.3" />
                            <path d="M6.7 18.4c.6.9 1.3 1.7 2.1 2.3" />
                            <path d="M17.3 17.9c-.5 1-1.1 1.8-1.9 2.5" />
                        </svg>
                    </span>
                    <div class="cloud-brand-text">
                        <div class="cloud-brand-title">{{ t('cloudAccountTitle') }}</div>
                        <div class="cloud-brand-subtitle">{{ t('cloudAccountSubtitle') }}</div>
                    </div>
                </div>
                <button class="cloud-close" type="button" @click="close">✕</button>
            </header>

            <div class="cloud-card-body">
                <template v-if="!isLoggedIn">
                    <div class="cloud-switch">
                        <button type="button" class="cloud-switch-item" :class="{ active: authMode === 'login' }" @click="switchMode('login')">
                            {{ t('cloudLogin') }}
                        </button>
                        <button type="button" class="cloud-switch-item" :class="{ active: authMode === 'register' }" @click="switchMode('register')">
                            {{ t('cloudRegister') }}
                        </button>
                    </div>

                    <form class="cloud-form" @submit.prevent="submitAuth">
                        <div class="cloud-field">
                            <label class="cloud-label">{{ t('cloudEmail') }}</label>
                            <input type="email" v-model="email" autocomplete="username" :disabled="busy" :placeholder="t('cloudEmailPlaceholder')">
                        </div>
                        <div class="cloud-field">
                            <label class="cloud-label">{{ t('cloudPassword') }}</label>
                            <input type="password" v-model="password" autocomplete="current-password" :disabled="busy" :placeholder="t('cloudPasswordPlaceholder')">
                        </div>
                        <button class="cloud-primary-button" type="submit" :disabled="busy || !email || !password">
                            {{ busy ? t('cloudSubmitting') : (authMode === 'login' ? t('cloudLogin') : t('cloudRegister')) }}
                        </button>
                    </form>

                    <p v-if="!secureStorageAvailable" class="cloud-warn">{{ t('cloudSecureStorageOff') }}</p>
                </template>

                <template v-else>
                    <div class="cloud-identity">
                        <span class="cloud-avatar">{{ userInitial }}</span>
                        <div class="cloud-identity-text">
                            <div class="cloud-identity-email">{{ userEmail }}</div>
                            <div class="cloud-identity-plan">{{ planName }} · {{ t('cloudExpiresAt') }} {{ expiresText }}</div>
                        </div>
                        <span class="cloud-plan-badge">{{ planId }}</span>
                    </div>

                    <div class="cloud-metrics">
                        <div class="cloud-metric">
                            <span class="cloud-metric-value">{{ currentProfileCount }}<i>/{{ maxProfiles }}</i></span>
                            <span class="cloud-metric-label">{{ t('cloudProfileQuota') }}</span>
                        </div>
                        <div class="cloud-metric">
                            <span class="cloud-metric-value">{{ activeDeviceCount }}<i>/{{ maxDevices }}</i></span>
                            <span class="cloud-metric-label">{{ t('cloudDeviceQuota') }}</span>
                        </div>
                    </div>

                    <div class="cloud-section">
                        <div class="cloud-section-title">{{ t('cloudRedeem') }}</div>
                        <div class="cloud-inline-row">
                            <input type="text" v-model="redeemCode" :disabled="busy" :placeholder="t('cloudRedeemPlaceholder')">
                            <button class="cloud-primary-button cloud-compact-button" type="button" :disabled="busy || !redeemCode" @click="submitRedeem">
                                {{ t('cloudRedeem') }}
                            </button>
                        </div>
                    </div>

                    <div class="cloud-section">
                        <div class="cloud-section-head">
                            <span class="cloud-section-title">{{ t('cloudDevices') }}</span>
                            <div class="cloud-section-tools">
                                <button class="cloud-ghost-button" type="button" :disabled="busy" @click="reloadDevices">
                                    {{ t('cloudRefreshDevices') }}
                                </button>
                                <button class="cloud-ghost-button" type="button" :disabled="busy" @click="refreshEntitlement">
                                    {{ t('cloudRefreshEntitlement') }}
                                </button>
                                <button class="cloud-ghost-button" type="button" :disabled="busy" @click="submitLogout">
                                    {{ t('cloudLogout') }}
                                </button>
                            </div>
                        </div>
                        <div class="cloud-device-list">
                            <div v-if="activeDevices.length === 0" class="cloud-empty">{{ t('cloudNoDevices') }}</div>
                            <div v-for="device in activeDevices" :key="device.deviceId" class="cloud-device-row">
                                <div class="cloud-device-meta">
                                    <div class="cloud-device-name">
                                        {{ device.deviceName || device.deviceId }}
                                        <span v-if="device.deviceId === deviceId" class="cloud-current-tag">{{ t('cloudCurrentDevice') }}</span>
                                    </div>
                                    <div class="cloud-device-sub">{{ device.os }} · {{ device.deviceId }}</div>
                                </div>
                                <button class="cloud-ghost-button cloud-danger-button" type="button" :disabled="busy" @click="confirmRevoke(device)">
                                    {{ t('cloudRevoke') }}
                                </button>
                            </div>
                        </div>
                    </div>
                </template>

                <div class="cloud-server-row" :class="{ 'cloud-server-row-centered': !isLoggedIn }">
                    <button type="button" class="cloud-server-toggle" @click="serverSettingsOpen = !serverSettingsOpen">
                        {{ t('cloudServerSettings') }}
                    </button>
                </div>
                <div v-if="serverSettingsOpen" class="cloud-server-panel">
                    <label class="cloud-label">{{ t('cloudServiceUrl') }}</label>
                    <div class="cloud-inline-row">
                        <input type="text" v-model="apiBaseUrl" :disabled="busy" :placeholder="defaultApiBaseUrl">
                        <button class="cloud-ghost-button" type="button" :disabled="busy" @click="saveApiUrl">{{ t('cloudSaveUrl') }}</button>
                    </div>
                </div>

                <p v-if="message" class="cloud-message" :class="{ 'cloud-message-error': messageIsError }">{{ message }}</p>
            </div>
        </div>
    </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';

const defaultApiBaseUrl = 'http://127.0.0.1:8787';

const uiStore = useUIStore();
const profileStore = useProfileStore();
const cloudAuthStore = useCloudAuthStore();

const t = (key) => window.t ? window.t(key) : key;

const apiBaseUrl = ref(defaultApiBaseUrl);
const authMode = ref('login');
const email = ref('');
const password = ref('');
const redeemCode = ref('');
const message = ref('');
const messageIsError = ref(false);
const serverSettingsOpen = ref(false);
let unsubscribeStateChange = null;

const busy = computed(() => cloudAuthStore.busy);
const isLoggedIn = computed(() => cloudAuthStore.isLoggedIn);
const planName = computed(() => cloudAuthStore.planName);
const planId = computed(() => cloudAuthStore.state.entitlement?.planId || '');
const maxProfiles = computed(() => cloudAuthStore.maxProfiles);
const maxDevices = computed(() => cloudAuthStore.maxDevices);
const activeDeviceCount = computed(() => Number(cloudAuthStore.state.activeDeviceCount ?? 0));
const deviceId = computed(() => cloudAuthStore.state.deviceId || '');
const userEmail = computed(() => cloudAuthStore.state.user?.email || '');
const userInitial = computed(() => (userEmail.value.charAt(0) || 'G').toUpperCase());
const secureStorageAvailable = computed(() => cloudAuthStore.state.secureStorageAvailable !== false);
const currentProfileCount = computed(() => profileStore.profiles.length);
const activeDevices = computed(() => cloudAuthStore.devices.filter((device) => device.revoked !== true));

const expiresText = computed(() => {
    const expiresAt = cloudAuthStore.state.entitlement?.expiresAt ?? cloudAuthStore.state.subscription?.expiresAt;
    if (!expiresAt) return t('cloudNeverExpires');
    return new Date(Number(expiresAt) * 1000).toLocaleString();
});

function setMessage(text, isError) {
    message.value = text || '';
    messageIsError.value = Boolean(isError);
}

function close() {
    uiStore.cloudAccountModalVisible = false;
}

function switchMode(mode) {
    authMode.value = mode;
    setMessage('', false);
}

async function saveApiUrl() {
    const result = await cloudAuthStore.saveApiUrl(apiBaseUrl.value);
    if (!result.ok) {
        setMessage(result.error.message, true);
        return;
    }
    setMessage(t('cloudUrlSaved'), false);
}

async function submitAuth() {
    if (busy.value) return;
    const action = authMode.value === 'login' ? cloudAuthStore.login : cloudAuthStore.register;
    const result = await action(email.value.trim(), password.value);
    if (!result.ok) {
        setMessage(result.error.message, true);
        return;
    }
    password.value = '';
    setMessage(authMode.value === 'login' ? t('cloudLoginSuccess') : t('cloudRegisterSuccess'), false);
    await cloudAuthStore.loadDevices();
}

async function submitRedeem() {
    const result = await cloudAuthStore.redeemCode(redeemCode.value.trim());
    if (!result.ok) {
        setMessage(result.error.message, true);
        return;
    }
    redeemCode.value = '';
    setMessage(t('cloudRedeemSuccess'), false);
}

async function submitLogout() {
    await cloudAuthStore.logout();
    setMessage(t('cloudLoggedOut'), false);
}

async function refreshEntitlement() {
    const result = await cloudAuthStore.refreshSession();
    if (!result.ok) {
        setMessage(result.error.message, true);
        return;
    }
    await cloudAuthStore.loadDevices();
    setMessage(t('cloudRefreshDone'), false);
}

async function reloadDevices() {
    await cloudAuthStore.loadDevices();
}

function confirmRevoke(device) {
    uiStore.showConfirm(t('cloudRevokeConfirm'), async () => {
        const result = await cloudAuthStore.revokeDevice(device.deviceId);
        if (!result.ok) {
            setMessage(result.error.message, true);
            return;
        }
        setMessage(device.deviceId === deviceId.value ? t('cloudRevokedCurrent') : t('cloudRevokedDevice'), false);
    });
}

async function syncFromStore() {
    apiBaseUrl.value = cloudAuthStore.state.apiBaseUrl || defaultApiBaseUrl;
    if (isLoggedIn.value) await cloudAuthStore.loadDevices();
}

watch(() => uiStore.cloudAccountModalVisible, async (visible) => {
    if (!visible) return;
    setMessage('', false);
    serverSettingsOpen.value = false;
    await cloudAuthStore.refreshState();
    await syncFromStore();
});

onMounted(() => {
    unsubscribeStateChange = cloudAuthStore.subscribeStateChanges(() => {
        apiBaseUrl.value = cloudAuthStore.state.apiBaseUrl || defaultApiBaseUrl;
    });
    cloudAuthStore.refreshState().then(() => {
        apiBaseUrl.value = cloudAuthStore.state.apiBaseUrl || defaultApiBaseUrl;
    }).catch(() => { });
});

onUnmounted(() => {
    if (unsubscribeStateChange) unsubscribeStateChange();
});
</script>

<style scoped>
.cloud-overlay {
    background:
        radial-gradient(120% 90% at 50% -10%, rgba(34, 211, 238, 0.16), rgba(6, 10, 15, 0) 62%),
        radial-gradient(80% 70% at 85% 105%, rgba(59, 118, 255, 0.12), rgba(6, 10, 15, 0) 60%),
        rgba(4, 7, 10, 0.86);
    -webkit-backdrop-filter: blur(18px) saturate(130%);
    backdrop-filter: blur(18px) saturate(130%);
    padding: 24px;
}

.cloud-card {
    position: relative;
    width: 480px;
    box-sizing: border-box;
    max-height: 88vh;
    display: flex;
    flex-direction: column;
    padding: 22px 24px 20px;
    border-radius: 20px;
    background: linear-gradient(168deg, #131a22 0%, #0d1218 46%, #0a0e13 100%);
    border: 1px solid rgba(255, 255, 255, 0.07);
    box-shadow:
        0 44px 90px rgba(0, 0, 0, 0.62),
        0 0 0 1px rgba(34, 211, 238, 0.05),
        inset 0 1px 0 rgba(255, 255, 255, 0.06);
    overflow: hidden;
}

.cloud-card::after {
    content: '';
    position: absolute;
    left: 24px;
    right: 24px;
    top: 0;
    height: 1px;
    background: linear-gradient(90deg, rgba(34, 211, 238, 0), rgba(34, 211, 238, 0.75), rgba(59, 118, 255, 0));
}

.cloud-card-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 18px;
}

.cloud-brand {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
}

.cloud-brand-mark {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    border-radius: 13px;
    display: grid;
    place-items: center;
    background: linear-gradient(140deg, #34e8ff 0%, #22c3f5 42%, #1f7bff 100%);
    box-shadow:
        0 12px 26px rgba(24, 158, 232, 0.34),
        inset 0 1px 0 rgba(255, 255, 255, 0.42);
}

.cloud-brand-mark svg {
    width: 25px;
    height: 25px;
    fill: none;
    stroke: #04131c;
    stroke-width: 1.55;
    stroke-linecap: round;
    stroke-linejoin: round;
}

.cloud-brand-text {
    min-width: 0;
}

.cloud-brand-title {
    font-size: 16.5px;
    font-weight: 600;
    letter-spacing: 0.3px;
    color: #f1f6fb;
}

.cloud-brand-subtitle {
    margin-top: 4px;
    font-size: 11.5px;
    letter-spacing: 0.3px;
    color: #74828f;
}

#cloudAccountModal button::before {
    display: none;
}

#cloudAccountModal button {
    box-sizing: border-box;
    padding: 0;
    border: none;
    box-shadow: none;
    filter: none;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
    text-transform: none;
    font-family: inherit;
}

#cloudAccountModal .cloud-close {
    width: 28px;
    height: 28px;
    flex-shrink: 0;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: #64707e;
    font-size: 13px;
    line-height: 1;
    cursor: pointer;
    transition: background 0.18s ease, color 0.18s ease;
}

#cloudAccountModal .cloud-close:hover {
    background: rgba(255, 255, 255, 0.07);
    box-shadow: none;
    color: #e6eef7;
}

.cloud-card-body {
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow-y: auto;
    padding-right: 2px;
}

.cloud-card-body::-webkit-scrollbar {
    width: 6px;
}

.cloud-card-body::-webkit-scrollbar-thumb {
    background: rgba(255, 255, 255, 0.12);
    border-radius: 3px;
}

.cloud-switch {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    padding: 4px;
    margin-bottom: 18px;
    border-radius: 13px;
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.06);
}

#cloudAccountModal .cloud-switch-item {
    height: 34px;
    border: 1px solid transparent;
    border-radius: 10px;
    background: transparent;
    color: #8693a0;
    font-size: 13px;
    letter-spacing: 0.3px;
    cursor: pointer;
    transition: color 0.18s ease, background 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
}

#cloudAccountModal .cloud-switch-item:hover {
    color: #c3d2df;
    box-shadow: none;
}

#cloudAccountModal .cloud-switch-item.active {
    color: #eafaff;
    background: linear-gradient(180deg, rgba(34, 211, 238, 0.24), rgba(34, 211, 238, 0.09));
    border-color: rgba(34, 211, 238, 0.42);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14);
}

.cloud-form {
    display: flex;
    flex-direction: column;
    gap: 14px;
}

.cloud-field {
    display: flex;
    flex-direction: column;
}

.cloud-label {
    display: block;
    margin-bottom: 7px;
    font-size: 11.5px;
    font-weight: 500;
    letter-spacing: 0.5px;
    color: #7d8a99;
}

.cloud-card input {
    width: 100%;
    height: 44px;
    margin: 0;
    padding: 0 14px;
    box-sizing: border-box;
    border-radius: 11px;
    border: 1px solid rgba(255, 255, 255, 0.08);
    background: rgba(7, 11, 15, 0.92);
    color: #e9f0f8;
    font-size: 13.5px;
    letter-spacing: 0.2px;
    outline: none;
    transition: border-color 0.18s ease, box-shadow 0.18s ease, background 0.18s ease;
}

.cloud-card input::placeholder {
    color: #4c5764;
}

.cloud-card input:focus {
    border-color: rgba(34, 211, 238, 0.62);
    background: rgba(9, 15, 21, 0.96);
    box-shadow: 0 0 0 3px rgba(34, 211, 238, 0.13);
}

.cloud-card input:disabled {
    opacity: 0.55;
}

#cloudAccountModal .cloud-primary-button {
    width: 100%;
    height: 46px;
    margin-top: 4px;
    border: none;
    border-radius: 12px;
    background: linear-gradient(118deg, #35e6ff 0%, #2196ff 52%, #3d6cff 100%);
    color: #041018;
    font-size: 14px;
    font-weight: 700;
    letter-spacing: 0.8px;
    cursor: pointer;
    box-shadow: 0 14px 30px rgba(33, 150, 255, 0.28);
    transition: transform 0.16s ease, box-shadow 0.16s ease, filter 0.16s ease;
}

#cloudAccountModal .cloud-primary-button:hover:not(:disabled) {
    filter: brightness(1.06);
    transform: translateY(-1px);
    box-shadow: 0 18px 34px rgba(33, 150, 255, 0.34);
}

#cloudAccountModal .cloud-primary-button:active:not(:disabled) {
    transform: translateY(0);
}

#cloudAccountModal .cloud-primary-button:disabled {
    opacity: 0.42;
    filter: none;
    cursor: not-allowed;
    box-shadow: none;
}

#cloudAccountModal .cloud-compact-button {
    width: auto;
    height: 42px;
    margin-top: 0;
    padding: 0 20px;
    flex-shrink: 0;
    font-size: 13px;
    letter-spacing: 0.4px;
}

.cloud-inline-row {
    display: flex;
    align-items: center;
    gap: 8px;
}

.cloud-inline-row input {
    flex: 1;
    min-width: 0;
}

#cloudAccountModal .cloud-ghost-button {
    height: 36px;
    padding: 0 13px;
    border-radius: 10px;
    border: 1px solid rgba(255, 255, 255, 0.09);
    background: rgba(255, 255, 255, 0.05);
    color: #c3d1df;
    font-size: 12px;
    letter-spacing: 0.2px;
    cursor: pointer;
    transition: background 0.18s ease, border-color 0.18s ease, color 0.18s ease;
}

#cloudAccountModal .cloud-ghost-button:hover:not(:disabled) {
    box-shadow: none;
    background: rgba(255, 255, 255, 0.09);
    border-color: rgba(255, 255, 255, 0.16);
    color: #eaf2fa;
}

#cloudAccountModal .cloud-ghost-button:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}

#cloudAccountModal .cloud-danger-button {
    color: #ff929f;
    border-color: rgba(246, 78, 96, 0.32);
    background: rgba(246, 78, 96, 0.1);
}

#cloudAccountModal .cloud-danger-button:hover:not(:disabled) {
    box-shadow: none;
    color: #ffb3bc;
    background: rgba(246, 78, 96, 0.18);
    border-color: rgba(246, 78, 96, 0.48);
}

.cloud-identity {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 13px 14px;
    border-radius: 14px;
    border: 1px solid rgba(34, 211, 238, 0.16);
    background: linear-gradient(120deg, rgba(34, 211, 238, 0.11), rgba(255, 255, 255, 0.02));
}

.cloud-avatar {
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    border-radius: 12px;
    display: grid;
    place-items: center;
    background: linear-gradient(140deg, #34e8ff, #1f7bff);
    color: #04131c;
    font-size: 15px;
    font-weight: 700;
}

.cloud-identity-text {
    flex: 1;
    min-width: 0;
}

.cloud-identity-email {
    font-size: 13.5px;
    font-weight: 600;
    color: #eef5fc;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cloud-identity-plan {
    margin-top: 4px;
    font-size: 11.5px;
    color: #8194a6;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cloud-plan-badge {
    flex-shrink: 0;
    padding: 4px 10px;
    border-radius: 999px;
    border: 1px solid rgba(34, 211, 238, 0.3);
    background: rgba(34, 211, 238, 0.1);
    color: #7fe4ff;
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.6px;
    text-transform: uppercase;
}

.cloud-metrics {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    margin-top: 12px;
}

.cloud-metric {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid rgba(255, 255, 255, 0.06);
    background: rgba(255, 255, 255, 0.035);
}

.cloud-metric-value {
    font-size: 18px;
    font-weight: 700;
    color: #eaf4ff;
    letter-spacing: 0.4px;
}

.cloud-metric-value i {
    font-style: normal;
    font-size: 11px;
    font-weight: 500;
    color: #6d7b89;
    margin-left: 1px;
}

.cloud-metric-label {
    font-size: 11px;
    letter-spacing: 0.4px;
    color: #7d8a99;
}

.cloud-section {
    margin-top: 14px;
    padding-top: 14px;
    border-top: 1px solid rgba(255, 255, 255, 0.06);
}

.cloud-section-title {
    display: block;
    margin-bottom: 9px;
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: 0.5px;
    color: #7d8a99;
}

.cloud-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 9px;
}

.cloud-section-head .cloud-section-title {
    margin-bottom: 0;
}

.cloud-section-tools {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    justify-content: flex-end;
}

.cloud-device-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: 176px;
    overflow-y: auto;
    padding-right: 2px;
}

.cloud-device-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 11px;
    border: 1px solid rgba(255, 255, 255, 0.05);
    background: rgba(255, 255, 255, 0.03);
    transition: border-color 0.18s ease, background 0.18s ease;
}

.cloud-device-row:hover {
    border-color: rgba(34, 211, 238, 0.24);
    background: rgba(34, 211, 238, 0.05);
}

.cloud-device-meta {
    min-width: 0;
}

.cloud-device-name {
    font-size: 12.5px;
    font-weight: 600;
    color: #e7eff8;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cloud-device-sub {
    margin-top: 3px;
    font-size: 11px;
    color: #76838f;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cloud-current-tag {
    margin-left: 6px;
    padding: 1px 6px;
    border-radius: 999px;
    background: rgba(34, 211, 238, 0.14);
    color: #7fe4ff;
    font-size: 10px;
    font-weight: 500;
}

.cloud-empty {
    padding: 14px;
    border-radius: 11px;
    border: 1px dashed rgba(255, 255, 255, 0.08);
    font-size: 12px;
    color: #6f7c8a;
    text-align: center;
}

.cloud-server-row {
    display: flex;
    justify-content: flex-start;
    margin-top: 14px;
}

.cloud-server-row-centered {
    justify-content: center;
}

#cloudAccountModal .cloud-server-toggle {
    padding: 4px 6px;
    border: none;
    background: transparent;
    color: #64717f;
    font-size: 11.5px;
    letter-spacing: 0.3px;
    cursor: pointer;
    transition: color 0.18s ease;
}

#cloudAccountModal .cloud-server-toggle:hover {
    color: #9dafc0;
    box-shadow: none;
}

.cloud-server-panel {
    margin-top: 8px;
    padding: 13px 14px;
    border-radius: 12px;
    border: 1px solid rgba(255, 255, 255, 0.06);
    background: rgba(255, 255, 255, 0.03);
}

.cloud-message {
    margin: 14px 0 0;
    padding: 9px 12px;
    border-radius: 10px;
    border: 1px solid rgba(34, 211, 238, 0.22);
    background: rgba(34, 211, 238, 0.09);
    font-size: 12px;
    color: #7fe4ff;
}

.cloud-message-error {
    border-color: rgba(246, 78, 96, 0.3);
    background: rgba(246, 78, 96, 0.11);
    color: #ff9da8;
}

.cloud-warn {
    margin: 12px 0 0;
    font-size: 11.5px;
    color: #e8b96a;
}
</style>
