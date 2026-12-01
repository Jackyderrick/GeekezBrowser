<template>
    <div id="cloudAccountModal" class="modal-overlay" :class="{ active: uiStore.cloudAccountModalVisible }" @mousedown.self="close">
        <div class="modal-content cloud-account-content">
            <div class="modal-header">
                <span>{{ t('cloudAccountTitle') }}</span>
                <span class="cloud-close" @click="close">✕</span>
            </div>

            <div class="modal-body cloud-account-body">
                <div class="cloud-url-row">
                    <label class="cloud-label">{{ t('cloudServiceUrl') }}</label>
                    <div class="cloud-url-input-row">
                        <input type="text" v-model="apiBaseUrl" :disabled="busy" :placeholder="defaultApiBaseUrl">
                        <button class="outline" :disabled="busy" @click="saveApiUrl">{{ t('cloudSaveUrl') }}</button>
                    </div>
                </div>

                <p v-if="!secureStorageAvailable" class="cloud-warn">{{ t('cloudSecureStorageOff') }}</p>

                <template v-if="!isLoggedIn">
                    <div class="cloud-tabs">
                        <div class="cloud-tab" :class="{ active: authMode === 'login' }" @click="switchMode('login')">
                            {{ t('cloudLogin') }}
                        </div>
                        <div class="cloud-tab" :class="{ active: authMode === 'register' }" @click="switchMode('register')">
                            {{ t('cloudRegister') }}
                        </div>
                    </div>

                    <form class="cloud-form" @submit.prevent="submitAuth">
                        <label class="cloud-label">{{ t('cloudEmail') }}</label>
                        <input type="email" v-model="email" autocomplete="username" :disabled="busy">
                        <label class="cloud-label">{{ t('cloudPassword') }}</label>
                        <input type="password" v-model="password" autocomplete="current-password" :disabled="busy">
                        <button type="submit" :disabled="busy || !email || !password">
                            {{ authMode === 'login' ? t('cloudLogin') : t('cloudRegister') }}
                        </button>
                    </form>
                </template>

                <template v-else>
                    <div class="cloud-summary">
                        <div class="cloud-summary-row">
                            <span class="cloud-label">{{ t('cloudEmail') }}</span>
                            <span class="cloud-value">{{ userEmail }}</span>
                        </div>
                        <div class="cloud-summary-row">
                            <span class="cloud-label">{{ t('cloudPlan') }}</span>
                            <span class="cloud-value">{{ planName }} <span class="cloud-plan-id">{{ planId }}</span></span>
                        </div>
                        <div class="cloud-summary-row">
                            <span class="cloud-label">{{ t('cloudExpiresAt') }}</span>
                            <span class="cloud-value">{{ expiresText }}</span>
                        </div>
                        <div class="cloud-summary-row">
                            <span class="cloud-label">{{ t('cloudProfileQuota') }}</span>
                            <span class="cloud-value">{{ currentProfileCount }} / {{ maxProfiles }}</span>
                        </div>
                        <div class="cloud-summary-row">
                            <span class="cloud-label">{{ t('cloudDeviceQuota') }}</span>
                            <span class="cloud-value">{{ activeDeviceCount }} / {{ maxDevices }}</span>
                        </div>
                    </div>

                    <div class="cloud-block">
                        <label class="cloud-label">{{ t('cloudRedeem') }}</label>
                        <div class="cloud-url-input-row">
                            <input type="text" v-model="redeemCode" :disabled="busy" :placeholder="t('cloudRedeemPlaceholder')">
                            <button :disabled="busy || !redeemCode" @click="submitRedeem">{{ t('cloudRedeem') }}</button>
                        </div>
                    </div>

                    <div class="cloud-block">
                        <div class="cloud-block-header">
                            <span class="cloud-label">{{ t('cloudDevices') }}</span>
                            <button class="outline cloud-small-button" :disabled="busy" @click="reloadDevices">
                                {{ t('cloudRefreshDevices') }}
                            </button>
                        </div>
                        <div v-if="activeDevices.length === 0" class="cloud-empty">{{ t('cloudNoDevices') }}</div>
                        <div v-for="device in activeDevices" :key="device.deviceId" class="cloud-device-row">
                            <div class="cloud-device-meta">
                                <div class="cloud-device-name">{{ device.deviceName || device.deviceId }}</div>
                                <div class="cloud-device-sub">
                                    {{ device.os }} · {{ device.deviceId }}
                                    <span v-if="device.deviceId === deviceId" class="cloud-current-tag">{{ t('cloudCurrentDevice') }}</span>
                                </div>
                            </div>
                            <button class="danger cloud-small-button" :disabled="busy" @click="confirmRevoke(device)">
                                {{ t('cloudRevoke') }}
                            </button>
                        </div>
                    </div>

                    <div class="cloud-actions">
                        <button class="outline" :disabled="busy" @click="refreshEntitlement">{{ t('cloudRefreshEntitlement') }}</button>
                        <button class="outline" :disabled="busy" @click="submitLogout">{{ t('cloudLogout') }}</button>
                    </div>
                </template>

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
.cloud-account-content {
    width: 560px;
}

.cloud-close {
    cursor: pointer;
}

.cloud-account-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.cloud-url-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.cloud-url-input-row {
    display: flex;
    gap: 8px;
    align-items: center;
}

.cloud-url-input-row input {
    flex: 1;
    min-width: 0;
}

.cloud-label {
    font-size: 12px;
    color: var(--text-secondary);
    opacity: 0.85;
}

.cloud-value {
    font-size: 13px;
    color: var(--text-primary);
    font-weight: 600;
}

.cloud-plan-id {
    font-size: 11px;
    opacity: 0.6;
    font-weight: 400;
    margin-left: 4px;
}

.cloud-tabs {
    display: flex;
    gap: 8px;
    border-bottom: 1px solid var(--border);
    padding-bottom: 8px;
}

.cloud-tab {
    font-size: 13px;
    padding: 4px 10px;
    border-radius: 6px;
    cursor: pointer;
    color: var(--text-secondary);
    border: 1px solid transparent;
}

.cloud-tab.active {
    color: var(--accent);
    border-color: var(--accent);
    background: var(--input-bg);
}

.cloud-form {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.cloud-summary {
    display: flex;
    flex-direction: column;
    gap: 6px;
    background: var(--input-bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 10px 12px;
}

.cloud-summary-row {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 12px;
}

.cloud-block {
    display: flex;
    flex-direction: column;
    gap: 8px;
    border-top: 1px solid var(--border);
    padding-top: 10px;
}

.cloud-block-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
}

.cloud-device-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: 8px;
}

.cloud-device-meta {
    min-width: 0;
}

.cloud-device-name {
    font-size: 13px;
    color: var(--text-primary);
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cloud-device-sub {
    font-size: 11px;
    color: var(--text-secondary);
    opacity: 0.8;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cloud-current-tag {
    margin-left: 6px;
    color: var(--accent);
}

.cloud-empty {
    font-size: 12px;
    color: var(--text-secondary);
    opacity: 0.7;
}

.cloud-small-button {
    padding: 2px 10px;
    font-size: 12px;
}

.cloud-actions {
    display: flex;
    gap: 10px;
    justify-content: flex-end;
    border-top: 1px solid var(--border);
    padding-top: 10px;
}

.cloud-message {
    margin: 0;
    font-size: 12px;
    color: var(--accent);
    min-height: 16px;
}

.cloud-message-error {
    color: #ff6b6b;
}

.cloud-warn {
    margin: 0;
    font-size: 11px;
    color: #ffb366;
}
</style>
