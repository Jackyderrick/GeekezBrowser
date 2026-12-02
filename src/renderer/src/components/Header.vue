<template>
    <header class="titlebar">
        <div class="brand">
            <span class="brand-mark">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 3 5 6v5.5c0 4.4 3 8 7 9.5 4-1.5 7-5.1 7-9.5V6l-7-3Z" />
                    <path d="m9.2 12 2 2 3.6-3.8" />
                </svg>
            </span>
            <span class="brand-name">GeekEZ Browser</span>
            <span v-if="appVersion" class="version-pill">v{{ appVersion }}</span>
        </div>

        <div class="titlebar-actions">
            <button class="sync-pill" :class="{ ready: cloudAuthStore.isLoggedIn }" @click="handleSyncClick">
                <span class="sync-dot"></span>
                <span>{{ syncLabel }}</span>
            </button>
            <button class="lang-button" @click="uiStore.toggleLang()">
                <span :class="{ active: uiStore.lang === 'cn' }">中文</span>
                <span class="lang-sep">/</span>
                <span :class="{ active: uiStore.lang === 'en' }">EN</span>
            </button>
        </div>
    </header>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { useSettingsStore } from '../store/useSettingsStore';

const uiStore = useUIStore();
const cloudAuthStore = useCloudAuthStore();
const settingsStore = useSettingsStore();
const appVersion = ref('');

const translate = (key) => (window.t ? window.t(key) : key);

const syncLabel = computed(() => (cloudAuthStore.isLoggedIn
    ? translate('cloudSyncReady')
    : translate('cloudSyncSignedOut')));

function handleSyncClick() {
    if (!cloudAuthStore.isLoggedIn) {
        uiStore.openCloudAccount();
        return;
    }
    uiStore.openSettings();
    settingsStore.setTab('cloud-sync');
}

onMounted(() => {
    window.electronAPI?.invoke?.('get-app-info')
        .then((info) => {
            if (info?.version) appVersion.value = String(info.version);
            if (info?.platform) document.documentElement.dataset.platform = info.platform;
            if (info?.nativeGlass) document.documentElement.dataset.nativeGlass = 'true';
            else delete document.documentElement.dataset.nativeGlass;
        })
        .catch(() => { });
});
</script>

<style scoped>
.titlebar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: var(--titlebar-height);
    flex: 0 0 var(--titlebar-height);
    padding: 0 154px 0 12px;
    background: var(--card-bg);
    border-bottom: 1px solid var(--border);
    -webkit-app-region: drag;
    user-select: none;
}

.brand {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.brand-mark {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    color: var(--accent);
    background: var(--accent-soft);
    border-radius: 5px;
}

.brand-name {
    font-size: 12px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--text-primary);
}

.version-pill {
    padding: 1px 6px;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 10.5px;
    color: var(--text-muted);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 4px;
}

.titlebar-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    -webkit-app-region: no-drag;
}

.sync-pill {
    height: 22px;
    padding: 0 9px;
    gap: 6px;
    font-size: 11px;
    font-weight: 500;
    color: var(--text-muted);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 999px;
    -webkit-app-region: no-drag;
    cursor: pointer;
}

.sync-pill.ready {
    color: #067647;
    background: #ECFDF3;
    border-color: #ABEFC6;
}

.sync-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #C9CDD4;
}

.sync-pill.ready .sync-dot {
    background: #12B76A;
    animation: sync-dot-pulse 2.4s ease-in-out infinite;
}

@keyframes sync-dot-pulse {
    0%, 100% {
        opacity: 1;
        transform: scale(1);
    }
    50% {
        opacity: 0.55;
        transform: scale(0.86);
    }
}

.lang-button {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 22px;
    padding: 0 8px;
    font-size: 11px;
    font-weight: 500;
    color: var(--text-secondary);
    background: transparent;
    border: 1px solid transparent;
    border-radius: 5px;
    -webkit-app-region: no-drag;
    cursor: pointer;
}

.lang-button .active {
    color: var(--accent);
    font-weight: 600;
}

.lang-sep {
    color: #C9CDD4;
}

.lang-button:hover:not(:disabled) {
    color: var(--accent);
    background: var(--accent-soft);
    border-color: #B7CCFA;
}
</style>
