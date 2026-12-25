<template>
    <div class="profile-card" :class="{ selected: isSelected, running: isRunning, failed: Boolean(recentFailure) }">
        <div class="card-head">
            <input type="checkbox" class="card-check" :checked="isSelected" @change="profileStore.toggleSelected(profile.id)">
            <span class="card-avatar" :class="{ accent: isRunning || isSelected }">{{ avatarLetter }}</span>
            <div class="card-title">
                <div class="card-name-line">
                    <span class="card-name" :title="profile.name">{{ profile.name }}</span>
                    <span class="card-kernel-chip" :title="$t('listUxKernelChipTitle')">{{ kernelLabel }}</span>
                </div>
                <span class="card-sub" :title="identityTitle">#{{ shortId }}</span>
            </div>
            <button v-if="isRunning" class="card-status running" type="button" :title="runningStatusTitle" @click="handleBringToFront">
                <span class="status-dot"></span>{{ $t('runningStatus') }}
                <span v-if="windowSlot" class="window-slot-badge">{{ $t('listUxWindowSlot').replace('{slot}', String(windowSlot)) }}</span>
            </button>
            <span v-else-if="isLaunching" class="card-status launching">
                <span class="status-dot"></span>{{ $t('launchingStatus') }}
            </span>
            <template v-else-if="recentFailure">
                <button class="card-status failed" type="button" data-action="recent-launch-failure" :title="recentFailure.summary" @click="handleOpenRecentFailure">
                    <span class="status-dot"></span>{{ $t('listUxRecentLaunchFailed') }}
                </button>
                <button class="retry-link" type="button" data-action="retry-launch-failure" :title="$t('listUxRetryLaunchTitle')" @click="handleOpenRecentFailure">{{ $t('listUxRetryLaunch') }}</button>
            </template>
            <span v-else class="card-status idle">
                <span class="status-dot"></span>{{ $t('statusReady') }}
            </span>
        </div>

        <div class="card-panel">
            <div class="panel-row proxy-row">
                <span class="panel-label">{{ $t('columnProxy') }}</span>
                <span class="proxy-proto">{{ proxyDisplay.proto }}</span>
                <span class="proxy-host" :title="proxyDisplay.title">{{ proxyDisplay.host }}</span>
                <span v-if="proxyDisplay.matched" class="latency-chip" :class="proxyDisplay.latencyState">{{ proxyDisplay.latencyText }}</span>
            </div>
            <div class="panel-row meta-row">
                <span v-if="cookieCount > 0" class="cookie-summary ready" :title="$t('columnCookie')">
                    <svg class="cookie-check" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="12" r="9" />
                        <path d="m8.4 12.2 2.5 2.5 4.7-5" />
                    </svg>
                    <span class="cookie-count">{{ cookieCount }}{{ $t('cookieUnit') }}</span>
                </span>
                <span v-else class="cookie-summary empty">{{ $t('cookieNone') }}</span>
                <span v-if="visibleTags.length" class="tag-group">
                    <span v-for="tag in visibleTags" :key="tag" class="tag-chip" :title="tag">{{ tag }}</span>
                    <span v-if="hiddenTagCount > 0" class="tag-chip more">+{{ hiddenTagCount }}</span>
                </span>
            </div>
        </div>

        <p v-if="notesPreview" class="card-notes" :title="profile.notes">{{ notesPreview }}</p>

        <div class="card-actions">
            <template v-if="isRunning">
                <button class="outline card-button grow" data-action="bring-to-front" :title="runningStatusTitle" @click="handleBringToFront">{{ bringToFrontLabel }}</button>
                <button class="soft-danger card-button" @click="handleClose">{{ $t('closeAction') }}</button>
            </template>
            <button v-else class="primary card-button grow" :disabled="isLaunching" @click="handleOpen()">{{ $t('openAction') }}</button>
            <button class="outline card-button" @click="handleEdit">{{ $t('editAction') }}</button>
            <button class="icon-btn" :title="$t('moreActions')" :aria-label="$t('moreActions')" @click.stop="emitOpenMenu">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                    <circle cx="5" cy="12" r="1.7" />
                    <circle cx="12" cy="12" r="1.7" />
                    <circle cx="19" cy="12" r="1.7" />
                </svg>
            </button>
        </div>
    </div>
</template>

<script setup>
import { computed } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore, matchProxyNodeForProfile, resolveProxyLatencyState } from '../store/useProfileStore';
import { useProxyStore } from '../store/useProxyStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';

const props = defineProps({
    profile: { type: Object, required: true },
    isRunning: { type: Boolean, default: false },
    isLaunching: { type: Boolean, default: false },
    isSelected: { type: Boolean, default: false },
    kernelLabel: { type: String, default: 'Core' }
});

const emit = defineEmits(['open-menu', 'bring-to-front']);

const uiStore = useUIStore();
const profileStore = useProfileStore();
const proxyStore = useProxyStore();
const cloudAuthStore = useCloudAuthStore();

const translate = (key) => (window.t ? window.t(key) : key);

const avatarLetter = computed(() => String(props.profile.name || 'G').trim().charAt(0).toUpperCase() || 'G');
const cookieCount = computed(() => Math.max(0, Number(props.profile.cookieCount) || 0));
const shortId = computed(() => String(props.profile.id || '').slice(0, 8));
const identityTitle = computed(() => `${props.profile.id} · ${props.kernelLabel}`);
const notesPreview = computed(() => String(props.profile.notes || '').trim());
const recentFailure = computed(() => profileStore.launchFailureOf(props.profile.id));
const windowSlot = computed(() => profileStore.windowSlotOf(props.profile.id));
const runningStatusTitle = computed(() => {
    const slot = windowSlot.value;
    return slot ? translate('listUxWindowSlotTitle').replace('{slot}', String(slot)) : translate('bringToFront');
});
const bringToFrontLabel = computed(() => {
    const slot = windowSlot.value;
    return slot ? translate('listUxBringToFrontWithSlot').replace('{slot}', String(slot)) : translate('bringToFront');
});

const proxyDisplay = computed(() => {
    const raw = String(props.profile.proxyStr || '').trim();
    if (!raw) {
        return {
            proto: translate('proxyDirectTag'),
            host: translate('proxyDirect'),
            matched: false,
            latencyState: 'unmatched',
            latencyText: '',
            title: translate('proxyDirect')
        };
    }
    const separatorIndex = raw.indexOf('://');
    const proto = separatorIndex >= 0 ? raw.slice(0, separatorIndex).toUpperCase() : 'PROXY';
    const rest = separatorIndex >= 0 ? raw.slice(separatorIndex + 3) : raw;
    const withoutAuth = rest.includes('@') ? rest.slice(rest.lastIndexOf('@') + 1) : rest;
    const host = withoutAuth.split('/')[0].split('?')[0];
    const remark = String(props.profile.preProxyRemark || '').trim();
    const node = matchProxyNodeForProfile(props.profile, proxyStore.settings.preProxies || []);
    if (!node) {
        return {
            proto,
            host: remark || host || '—',
            matched: false,
            latencyState: 'unmatched',
            latencyText: '',
            title: `${proto} ${host}`
        };
    }
    const state = resolveProxyLatencyState(node);
    const latency = Number(node.latency);
    const latencyText = state === 'ok'
        ? translate('listUxProxyLatencyOk').replace('{latency}', String(Math.round(latency)))
        : state === 'failed' ? translate('listUxProxyLatencyFailed') : translate('listUxProxyLatencyUntested');
    const nodeRemark = String(node.remark || '').trim() || remark || host || '—';
    return {
        proto,
        host: nodeRemark,
        matched: true,
        latencyState: state,
        latencyText,
        title: `${translate('listUxProxyMatchedTitle').replace('{remark}', nodeRemark)} · ${proto} ${host}`
    };
});

const visibleTags = computed(() => (props.profile.tags || []).filter(Boolean).slice(0, 2));
const hiddenTagCount = computed(() => Math.max(0, (props.profile.tags || []).filter(Boolean).length - 2));

function requireLogin() {
    if (cloudAuthStore.isLoggedIn) return true;
    uiStore.openCloudAccount();
    return false;
}

async function handleOpen(allowIpDrift = false) {
    if (!requireLogin()) return;
    const result = await profileStore.launchProfile(props.profile, { allowIpDrift });
    if (result.success) return;
    uiStore.openSingleLaunchFailure(props.profile, {
        rawMessage: result.message,
        diagnostic: result.diagnostic || null
    });
}

async function handleClose() {
    try {
        await profileStore.stopProfile(props.profile);
    } catch (error) {
        uiStore.showAlert(error.message || String(error));
    }
}

function handleBringToFront() {
    if (!requireLogin()) return;
    emit('bring-to-front', props.profile);
}

function handleOpenRecentFailure() {
    profileStore.openRecentLaunchFailure(props.profile);
}

function handleEdit() {
    uiStore.openEditModal(props.profile.id);
}

function emitOpenMenu(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    emit('open-menu', { right: rect.right, bottom: rect.bottom }, props.profile);
}
</script>

<style scoped>
.profile-card {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 12px;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
    box-shadow: var(--shadow-card);
    transition: border-color 0.2s var(--ease-smooth), box-shadow 0.2s var(--ease-smooth), transform 0.2s var(--ease-smooth);
}

.profile-card:hover {
    border-color: var(--border-strong);
    box-shadow: 0 8px 20px rgba(15, 23, 42, 0.08);
    transform: translateY(-2px);
}

.profile-card.selected {
    border-color: #B7CCFA;
    background: #FBFCFF;
}

.profile-card.running {
    border-color: #ABEFC6;
}

.profile-card.running:hover {
    border-color: #75E0A7;
}

.profile-card.failed {
    border-color: #FECDCA;
}

@media (prefers-reduced-motion: reduce) {
    .profile-card {
        transition: none;
    }

    .profile-card:hover {
        transform: none;
    }
}

.card-head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.card-check {
    width: 13px;
    height: 13px;
    margin: 0;
    flex: 0 0 13px;
    cursor: pointer;
}

.card-avatar {
    flex: 0 0 30px;
    width: 30px;
    height: 30px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    font-weight: 700;
    color: var(--text-primary);
    background: #F3F5F8;
    border: 1px solid var(--border);
    border-radius: 8px;
}

.card-avatar.accent {
    color: var(--accent);
    background: var(--accent-soft);
    border-color: var(--accent-border);
}

.card-title {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1 1 auto;
}

.card-name-line {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.card-name {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-primary);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    min-width: 0;
}

.card-kernel-chip {
    flex: 0 0 auto;
    height: 16px;
    padding: 0 5px;
    display: inline-flex;
    align-items: center;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 9.5px;
    font-weight: 600;
    color: #475467;
    background: #F3F5F8;
    border: 1px solid var(--border);
    border-radius: 4px;
    white-space: nowrap;
}

.card-sub {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 10.5px;
    color: var(--text-muted);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.card-status {
    flex: 0 0 auto;
    height: 22px;
    padding: 0 8px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 10.5px;
    font-weight: 500;
    border: 1px solid var(--border);
    border-radius: 999px;
    white-space: nowrap;
}

button.card-status {
    cursor: pointer;
}

.card-status.idle {
    color: #4E5969;
    background: #F3F5F8;
    border-color: #E5E8EF;
}

.card-status.running {
    color: #067647;
    background: #ECFDF3;
    border-color: #ABEFC6;
}

.card-status.launching {
    color: #A15C00;
    background: #FFF7E8;
    border-color: #FFE0B2;
}

.card-status.failed {
    color: var(--danger);
    background: var(--danger-soft);
    border-color: #FECDCA;
}

.window-slot-badge {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 9.5px;
    font-weight: 700;
    padding: 0 4px;
    height: 15px;
    display: inline-flex;
    align-items: center;
    color: #067647;
    background: #FFFFFF;
    border: 1px solid #ABEFC6;
    border-radius: 999px;
}

.retry-link {
    flex: 0 0 auto;
    height: 20px;
    padding: 0 5px;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--accent);
    background: transparent;
    border: 1px solid var(--accent-border);
    border-radius: 4px;
    white-space: nowrap;
}

.retry-link:hover:not(:disabled) {
    background: var(--accent-soft);
}

.status-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: #86909C;
    flex: 0 0 5px;
}

.card-status.running .status-dot {
    width: 6px;
    height: 6px;
    flex: 0 0 6px;
    background: #12B76A;
    animation: cardStatusPulse 2s ease-in-out infinite;
}

.card-status.launching .status-dot {
    background: #F79009;
    animation: cardStatusPulse 1.6s ease-in-out infinite;
}

.card-status.failed .status-dot {
    background: var(--danger);
}

@keyframes cardStatusPulse {
    0%,
    100% {
        opacity: 1;
        transform: scale(1);
    }

    50% {
        opacity: 0.45;
        transform: scale(0.82);
    }
}

.card-panel {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 8px 10px;
    background: var(--canvas);
    border: 1px solid #ECEFF5;
    border-radius: 8px;
}

.panel-row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.panel-label {
    flex: 0 0 auto;
    font-size: 10px;
    color: var(--text-muted);
    letter-spacing: 0.2px;
    white-space: nowrap;
}

.proxy-proto {
    flex: 0 0 auto;
    height: 18px;
    padding: 0 5px;
    display: inline-flex;
    align-items: center;
    font-size: 9.5px;
    font-weight: 600;
    letter-spacing: 0.3px;
    color: #475467;
    background: #FFFFFF;
    border: 1px solid var(--border);
    border-radius: 4px;
    white-space: nowrap;
}

.proxy-host {
    display: block;
    flex: 1 1 0;
    min-width: 0;
    font-size: 11px;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.latency-chip {
    flex: 0 0 auto;
    height: 18px;
    padding: 0 5px;
    display: inline-flex;
    align-items: center;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 9.5px;
    font-weight: 600;
    border: 1px solid var(--border);
    border-radius: 999px;
    white-space: nowrap;
}

.latency-chip.ok {
    color: #067647;
    background: #ECFDF3;
    border-color: #ABEFC6;
}

.latency-chip.failed {
    color: var(--danger);
    background: var(--danger-soft);
    border-color: #FECDCA;
}

.latency-chip.untested {
    color: #4E5969;
    background: #F3F5F8;
    border-color: #E5E8EF;
}

.meta-row {
    justify-content: space-between;
    gap: 8px;
}

.cookie-summary {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex: 0 0 auto;
    font-size: 10.5px;
    color: var(--text-muted);
}

.cookie-summary.ready {
    color: #067647;
}

.cookie-check {
    flex: 0 0 auto;
}

.cookie-count {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-weight: 500;
}

.tag-group {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    min-width: 0;
    overflow: hidden;
}

.tag-chip {
    flex: 0 1 auto;
    max-width: 72px;
    height: 18px;
    padding: 0 6px;
    display: inline-flex;
    align-items: center;
    font-size: 10px;
    font-weight: 500;
    color: #475467;
    background: #FFFFFF;
    border: 1px solid var(--border);
    border-radius: 4px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.tag-chip.more {
    flex: 0 0 auto;
    color: var(--text-muted);
    background: transparent;
    border-style: dashed;
}

.card-notes {
    margin: 0;
    font-size: 11px;
    line-height: 1.45;
    color: var(--text-muted);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.card-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-top: 9px;
    border-top: 1px solid #F0F2F7;
}

.card-button {
    height: 28px;
    padding: 0 10px;
    font-size: 11.5px;
    flex: 0 0 auto;
    white-space: nowrap;
}

.card-button.grow {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.icon-btn {
    flex: 0 0 30px;
    width: 30px;
    height: 28px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted);
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
}

.icon-btn:hover:not(:disabled) {
    color: var(--accent);
    background: var(--accent-soft);
    border-color: #B7CCFA;
}
</style>
