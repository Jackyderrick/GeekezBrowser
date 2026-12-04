<template>
    <aside class="sidebar">
        <nav class="sidebar-nav">
            <div class="nav-group">
                <div class="nav-group-title">{{ $t('sidebarGroupWorkspace') }}</div>

                <button class="nav-item active">
                    <span class="nav-icon">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M12 3 3 7.5 12 12l9-4.5L12 3Z" />
                            <path d="M3 12.5 12 17l9-4.5" />
                            <path d="M3 17 12 21.5 21 17" />
                        </svg>
                    </span>
                    <span class="nav-label">{{ $t('sidebarProfiles') }}</span>
                    <span class="nav-badge">{{ profileStore.profiles.length }}</span>
                </button>

                <button class="nav-item" @click="uiStore.openFingerprintCheckModal()">
                    <span class="nav-icon">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M4 8.5V6.5A2.5 2.5 0 0 1 6.5 4h2" />
                            <path d="M15.5 4h2A2.5 2.5 0 0 1 20 6.5v2" />
                            <path d="M20 15.5v2a2.5 2.5 0 0 1-2.5 2.5h-2" />
                            <path d="M8.5 20h-2A2.5 2.5 0 0 1 4 17.5v-2" />
                            <path d="M8 12h8" />
                        </svg>
                    </span>
                    <span class="nav-label">{{ $t('sidebarFingerprintCheck') }}</span>
                </button>
            </div>

            <div class="nav-group">
                <div class="nav-group-title">{{ $t('sidebarGroupResources') }}</div>

                <button class="nav-item" @click="uiStore.openProxyManager()">
                    <span class="nav-icon">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <rect x="2" y="14" width="8" height="6" rx="1.5" />
                            <rect x="14" y="14" width="8" height="6" rx="1.5" />
                            <path d="M6 14V9h12v5" />
                            <path d="M12 9V4" />
                        </svg>
                    </span>
                    <span class="nav-label">{{ $t('sidebarProxies') }}</span>
                </button>

                <button class="nav-item" @click="openExtensions">
                    <span class="nav-icon">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M10 3h4v4a2 2 0 1 0 4 0V6h3v6h-3a2 2 0 1 0 0 4h3v5h-6v-3a2 2 0 1 0-4 0v3H4v-6h3a2 2 0 1 0 0-4H4V6h6V3Z" />
                        </svg>
                    </span>
                    <span class="nav-label">{{ $t('sidebarExtensions') }}</span>
                </button>
            </div>

            <div class="nav-group">
                <div class="nav-group-title">{{ $t('sidebarGroupSystem') }}</div>

                <button class="nav-item" @click="openCloudSync">
                    <span class="nav-icon">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M7 18a4 4 0 0 1-.6-7.96 5.5 5.5 0 0 1 10.7-1.2A4.5 4.5 0 0 1 17.5 18H7Z" />
                            <path d="M12 12v5" />
                            <path d="m9.6 14.6 2.4-2.6 2.4 2.6" />
                        </svg>
                    </span>
                    <span class="nav-label">{{ $t('sidebarCloudSync') }}</span>
                    <span class="nav-dot" :class="{ online: cloudAuthStore.isLoggedIn }"></span>
                </button>

                <button class="nav-item" @click="openGlobalSettings">
                    <span class="nav-icon">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <circle cx="12" cy="12" r="3.2" />
                            <path d="M19.4 15a1.6 1.6 0 0 0 .32 1.76l.06.06a1.94 1.94 0 1 1-2.74 2.74l-.06-.06A1.6 1.6 0 0 0 15 19.4a1.6 1.6 0 0 0-1 1.47V21a1.94 1.94 0 1 1-3.88 0v-.09A1.6 1.6 0 0 0 9 19.4a1.6 1.6 0 0 0-1.76.32l-.06.06a1.94 1.94 0 1 1-2.74-2.74l.06-.06A1.6 1.6 0 0 0 4.6 15a1.6 1.6 0 0 0-1.47-1H3a1.94 1.94 0 1 1 0-3.88h.09A1.6 1.6 0 0 0 4.6 9a1.6 1.6 0 0 0-.32-1.76l-.06-.06a1.94 1.94 0 1 1 2.74-2.74l.06.06A1.6 1.6 0 0 0 9 4.6a1.6 1.6 0 0 0 1-1.47V3a1.94 1.94 0 1 1 3.88 0v.09A1.6 1.6 0 0 0 15 4.6a1.6 1.6 0 0 0 1.76-.32l.06-.06a1.94 1.94 0 1 1 2.74 2.74l-.06.06A1.6 1.6 0 0 0 19.4 9v.09a1.6 1.6 0 0 0 1.47 1H21a1.94 1.94 0 1 1 0 3.88h-.09a1.6 1.6 0 0 0-1.47 1.03Z" />
                        </svg>
                    </span>
                    <span class="nav-label">{{ $t('sidebarSettings') }}</span>
                </button>
            </div>
        </nav>

        <div class="sidebar-bottom">
            <div v-if="cloudAuthStore.isLoggedIn && quotaLimit > 0" class="quota-block">
                <div class="quota-row">
                    <span>{{ $t('quotaLabel') }}</span>
                    <span class="quota-value">{{ profileStore.profiles.length }} / {{ quotaLimit }}</span>
                </div>
                <div class="quota-track">
                    <div class="quota-fill" :style="{ width: quotaPercent + '%' }"></div>
                </div>
            </div>

            <div class="sidebar-version">{{ engineVersion }}</div>
        </div>
    </aside>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { useSettingsStore } from '../store/useSettingsStore';

const uiStore = useUIStore();
const profileStore = useProfileStore();
const cloudAuthStore = useCloudAuthStore();
const settingsStore = useSettingsStore();

const engineVersion = ref('');
const appVersion = ref('');

const formatKernelTag = (snapshot) => {
    if (!snapshot) return '';
    if (snapshot.engine === 'fingerprint-chromium') {
        return snapshot.major ? `FP Core ${snapshot.major}` : 'FP Core';
    }
    return snapshot.major ? `Chromium ${snapshot.major}` : '';
};

const applyKernelTag = (snapshot) => {
    const parts = [];
    if (appVersion.value) parts.push(`v${appVersion.value}`);
    const kernelTag = formatKernelTag(snapshot);
    if (kernelTag) parts.push(kernelTag);
    engineVersion.value = parts.join(' · ');
};

const quotaLimit = computed(() => cloudAuthStore.maxProfiles || 0);
const quotaPercent = computed(() => {
    const limit = quotaLimit.value;
    if (!limit) return 0;
    return Math.min(100, Math.round((profileStore.profiles.length / limit) * 100));
});

function requireLogin() {
    if (cloudAuthStore.isLoggedIn) return true;
    uiStore.openCloudAccount();
    return false;
}

function openExtensions() {
    uiStore.openSettings();
    settingsStore.setTab('extensions');
}

function openCloudSync() {
    if (!requireLogin()) return;
    uiStore.openSettings();
    settingsStore.setTab('cloud-sync');
}

function openGlobalSettings() {
    uiStore.openSettings();
    settingsStore.setTab('advanced');
}

onMounted(async () => {
    const info = await window.electronAPI?.invoke?.('get-app-info').catch(() => null);
    const version = String(info?.version || '').trim();
    if (version) appVersion.value = version;
    applyKernelTag(info?.kernelSnapshot || info?.kernelVersion);
});

watch(() => settingsStore.kernelStatus?.activeKernel, (activeKernel) => {
    if (!activeKernel) return;
    applyKernelTag(activeKernel);
});
</script>

<style scoped>
.sidebar {
    width: var(--sidebar-width);
    flex: 0 0 var(--sidebar-width);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 14px 10px 12px;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
    box-shadow: var(--shadow-card);
    overflow: hidden;
}

.sidebar-nav {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-height: 0;
    overflow-y: auto;
}

.nav-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.nav-group-title {
    padding: 0 10px;
    margin-bottom: 4px;
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--text-muted);
}

.nav-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 36px;
    padding: 0 10px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--text-secondary);
    background: transparent;
    border: 1px solid transparent;
    border-radius: 8px;
    justify-content: flex-start;
    position: relative;
    transition: background-color 0.18s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.18s cubic-bezier(0.22, 1, 0.36, 1), color 0.18s cubic-bezier(0.22, 1, 0.36, 1), transform 0.14s cubic-bezier(0.22, 1, 0.36, 1);
}

.nav-item::before {
    content: '';
    position: absolute;
    left: 4px;
    top: 8px;
    bottom: 8px;
    width: 3px;
    border-radius: 99px;
    background: var(--accent);
    opacity: 0;
    transform: scaleY(0.4);
    transition: opacity 0.18s var(--ease-smooth), transform 0.22s var(--ease-smooth);
}

.nav-item.active::before {
    opacity: 1;
    transform: scaleY(1);
}

.nav-item:active:not(:disabled) {
    transform: scale(0.98);
}

.nav-item:hover:not(:disabled) {
    color: var(--text-primary);
    background: var(--surface-hover);
    border-color: transparent;
}

.nav-item.active {
    color: var(--accent);
    font-weight: 600;
    background: var(--accent-soft);
    border-color: var(--accent-border);
}

.nav-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 auto;
    transition: transform 0.18s var(--ease-smooth);
}

.nav-item:hover .nav-icon {
    transform: scale(1.06);
}

.nav-label {
    flex: 1 1 auto;
    text-align: left;
}

.nav-badge {
    min-width: 22px;
    height: 18px;
    padding: 0 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--accent);
    background: rgba(36, 104, 242, 0.1);
    border-radius: 9px;
}

.nav-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #C9CDD4;
}

.nav-dot.online {
    background: #12B76A;
}

.sidebar-bottom {
    flex: 0 0 auto;
    padding: 10px 4px 0;
    margin-top: 10px;
}

.quota-block {
    width: 100%;
    padding: 8px 6px 0;
    border-top: 1px solid var(--border);
}

.quota-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 5px;
    font-size: 10.5px;
    color: var(--text-secondary);
}

.quota-value {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    color: var(--text-primary);
}

.quota-track {
    height: 4px;
    overflow: hidden;
    background: #E9ECF2;
    border-radius: 4px;
}

.quota-fill {
    height: 100%;
    background: var(--accent);
    border-radius: 4px;
    transition: width 0.25s ease;
}

.sidebar-version {
    margin-top: 8px;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 10px;
    color: var(--text-muted);
    text-align: center;
}
</style>
