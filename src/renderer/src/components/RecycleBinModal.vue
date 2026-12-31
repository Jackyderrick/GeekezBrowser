<template>
    <div
        id="recycleBinModal"
        class="modal-overlay recycle-bin-overlay"
        :class="{ active: visible }"
        role="dialog"
        aria-modal="true"
        :aria-hidden="!visible"
        @mousedown.self="handleOverlayClick"
    >
        <div class="modal-content recycle-bin-modal ui-modal-shell">
            <div class="modal-header recycle-bin-header">
                <div class="recycle-bin-heading">
                    <span class="recycle-bin-mark" aria-hidden="true">R</span>
                    <div class="recycle-bin-title-group">
                        <span class="recycle-bin-title">{{ t('recycleBinTitle') }}</span>
                        <span class="recycle-bin-count">{{ t('recycleBinCount', { count: entries.length }) }}</span>
                    </div>
                </div>
                <div class="recycle-bin-header-actions">
                    <button type="button" class="recycle-bin-ghost" :disabled="loading || busy" @click="loadEntries">
                        {{ t('recycleBinRefresh') }}
                    </button>
                    <button
                        type="button"
                        class="ui-modal-close"
                        :disabled="busy"
                        :aria-label="t('recycleBinClose')"
                        @click="close"
                    >
                        ✕
                    </button>
                </div>
            </div>

            <p class="recycle-bin-subtitle">{{ subtitleText }}</p>

            <div class="recycle-bin-toolbar">
                <span class="recycle-bin-security">{{ t('recycleBinSecurityNote') }}</span>
                <button
                    type="button"
                    class="recycle-bin-danger recycle-bin-empty-action"
                    :disabled="loading || busy || entries.length === 0"
                    @click="requestEmptyConfirm"
                >
                    {{ t('recycleBinEmptyAll') }}
                </button>
            </div>

            <div v-if="notice" class="recycle-bin-notice" :class="`tone-${notice.tone}`" role="status">
                <span class="recycle-bin-notice-text">{{ notice.text }}</span>
                <button
                    type="button"
                    class="recycle-bin-notice-close"
                    :aria-label="t('recycleBinClose')"
                    @click="clearNotice"
                >
                    ✕
                </button>
            </div>

            <div class="modal-body recycle-bin-body">
                <div v-if="loading && entries.length === 0" class="recycle-bin-state">{{ t('recycleBinLoading') }}</div>
                <div v-else-if="entries.length === 0" class="recycle-bin-empty">
                    <span class="recycle-bin-empty-mark" aria-hidden="true">♻</span>
                    <span class="recycle-bin-empty-title">{{ t('recycleBinEmptyTitle') }}</span>
                    <span class="recycle-bin-empty-desc">{{ emptyDescText }}</span>
                </div>
                <ul v-else class="recycle-bin-list">
                    <li v-for="entry in entries" :key="entry.id" class="recycle-bin-card">
                        <div class="recycle-bin-card-main">
                            <div class="recycle-bin-card-head">
                                <span class="recycle-bin-name" :title="entry.name">{{ entry.name || entry.id }}</span>
                                <span class="recycle-bin-id">#{{ shortId(entry.id) }}</span>
                                <span class="recycle-bin-days" :class="{ urgent: Number(entry.remainingDays) <= 3 }">
                                    {{ remainingText(entry) }}
                                </span>
                            </div>
                            <div class="recycle-bin-meta">
                                <span class="recycle-bin-meta-item">
                                    <span class="recycle-bin-meta-label">{{ t('recycleBinProxy') }}</span>
                                    <span class="recycle-bin-meta-value mono">{{ proxyText(entry) }}</span>
                                </span>
                                <span class="recycle-bin-meta-item">
                                    <span class="recycle-bin-meta-label">{{ t('recycleBinDeletedAt') }}</span>
                                    <span class="recycle-bin-meta-value">{{ formatDeletedAt(entry.deletedAt) }}</span>
                                </span>
                                <span class="recycle-bin-meta-item">
                                    <span class="recycle-bin-meta-value">
                                        {{ entry.hasData ? t('recycleBinHasData') : t('recycleBinNoData') }}
                                    </span>
                                </span>
                            </div>
                            <div v-if="entry.tags && entry.tags.length" class="recycle-bin-tags">
                                <span v-for="tag in entry.tags.slice(0, 4)" :key="tag" class="recycle-bin-tag">{{ tag }}</span>
                            </div>
                        </div>
                        <div class="recycle-bin-card-actions">
                            <button
                                type="button"
                                class="primary recycle-bin-restore"
                                :disabled="busy"
                                @click="restoreEntry(entry)"
                            >
                                {{ isRestoring(entry.id) ? t('recycleBinRestoring') : t('recycleBinRestore') }}
                            </button>
                            <button
                                type="button"
                                class="recycle-bin-danger"
                                :disabled="busy"
                                @click="requestPurgeConfirm(entry)"
                            >
                                {{ isPurging(entry.id) ? t('recycleBinPurging') : t('recycleBinPurge') }}
                            </button>
                        </div>
                    </li>
                </ul>
            </div>

            <div
                v-if="confirmState"
                class="recycle-bin-confirm-layer"
                role="alertdialog"
                aria-modal="true"
                @mousedown.self="cancelConfirm"
            >
                <div class="recycle-bin-confirm ui-modal-shell">
                    <h3 class="recycle-bin-confirm-title">{{ confirmState.title }}</h3>
                    <p class="recycle-bin-confirm-desc">{{ confirmState.description }}</p>
                    <div class="recycle-bin-confirm-actions">
                        <button type="button" class="recycle-bin-ghost" :disabled="busy" @click="cancelConfirm">
                            {{ t('recycleBinCancel') }}
                        </button>
                        <button
                            type="button"
                            class="recycle-bin-danger recycle-bin-confirm-danger"
                            :disabled="busy"
                            @click="executeConfirm"
                        >
                            {{ confirmState.confirmLabel }}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';

const props = defineProps({
    visible: { type: Boolean, default: false },
    retentionDays: { type: Number, default: 30 }
});

const emit = defineEmits(['update:visible', 'close', 'restored', 'changed', 'count-change', 'guard-blocked']);

const FAILURE_CODE_KEYS = {
    INVALID_PROFILE_ID: 'recycleBinInvalidId',
    PROFILE_RUNNING: 'recycleBinProfileRunning',
    RECYCLE_ENTRY_NOT_FOUND: 'recycleBinNotFound',
    PROFILE_NOT_FOUND: 'recycleBinNotFound',
    PROFILE_ALREADY_EXISTS: 'recycleBinConflict',
    PROFILE_DIRECTORY_CONFLICT: 'recycleBinConflict',
    RECYCLE_DATA_MISSING: 'recycleBinDataMissing',
    RECYCLE_ENTRY_CORRUPT: 'recycleBinEntryCorrupt'
};

const AUTH_CODE_KEYS = {
    AUTH_REQUIRED: 'cloudAuthRequired',
    USER_BANNED: 'cloudUserBanned',
    AUTH_OFFLINE_EXPIRED: 'cloudOfflineExpired'
};

const entries = ref([]);
const loading = ref(false);
const busy = ref(false);
const notice = ref(null);
const confirmState = ref(null);
const restoringIds = reactive(new Set());
const purgingIds = reactive(new Set());
const retentionDays = ref(Number(props.retentionDays) || 30);

function translate(key, params = {}) {
    const translator = typeof window !== 'undefined' && typeof window.t === 'function' ? window.t : null;
    let text = translator ? translator(key) : key;
    if (text === undefined || text === null || text === '') text = key;
    Object.entries(params).forEach(([name, value]) => {
        text = text.split(`{${name}}`).join(String(value));
    });
    return text;
}

const t = translate;
const subtitleText = computed(() => t('recycleBinSubtitle', { days: retentionDays.value }));
const emptyDescText = computed(() => t('recycleBinEmptyDesc', { days: retentionDays.value }));

function readBridge() {
    return typeof window !== 'undefined' ? window.electronAPI : null;
}

async function invokeRecycleBin(method, channel, ...args) {
    const api = readBridge();
    if (api && typeof api[method] === 'function') return await api[method](...args);
    if (api && typeof api.invoke === 'function') return await api.invoke(channel, ...args);
    throw new Error('IPC bridge unavailable');
}

function showNotice(tone, text) {
    notice.value = { tone, text };
}

function clearNotice() {
    notice.value = null;
}

function isRestoring(id) {
    return restoringIds.has(id);
}

function isPurging(id) {
    return purgingIds.has(id);
}

function shortId(id) {
    return String(id || '').slice(0, 8);
}

function proxyText(entry) {
    const summary = String(entry?.proxySummary || '').trim();
    const protocol = String(entry?.proxyProtocol || '').trim().toUpperCase();
    if (protocol === 'DIRECT' || summary.toUpperCase() === 'DIRECT') return t('recycleBinDirect');
    if (!summary || protocol === 'UNSET' || summary.toUpperCase() === 'UNSET') return t('recycleBinUnset');
    return summary;
}

function formatDeletedAt(timestamp) {
    const parsed = Number(timestamp);
    if (!Number.isFinite(parsed)) return '—';
    try {
        const locale = typeof window !== 'undefined' && window.curLang === 'cn' ? 'zh-CN' : 'en-US';
        return new Intl.DateTimeFormat(locale, {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
        }).format(new Date(parsed));
    } catch (error) {
        return new Date(parsed).toLocaleString();
    }
}

function remainingText(entry) {
    const days = Math.max(0, Number(entry?.remainingDays) || 0);
    if (days <= 0) return t('recycleBinExpiresToday');
    return t('recycleBinExpiresIn', { days });
}

function describeFailure(result, fallbackKey) {
    const code = String(result?.code || '');
    if (code === 'PROFILE_LIMIT_EXCEEDED') {
        const limit = Number(result?.maxProfiles);
        const current = Number(result?.currentProfiles);
        if (Number.isFinite(limit) && limit > 0) {
            return t('recycleBinQuotaExceeded', {
                limit,
                current: Number.isFinite(current) ? current : 0
            });
        }
    }
    if (FAILURE_CODE_KEYS[code]) return t(FAILURE_CODE_KEYS[code]);
    if (AUTH_CODE_KEYS[code]) return t(AUTH_CODE_KEYS[code]);
    return t(fallbackKey, { message: result?.message || code || '' });
}

async function loadEntries() {
    loading.value = true;
    try {
        const result = await invokeRecycleBin('listRecycleBin', 'list-recycle-bin');
        if (result && result.success === false) {
            showNotice('error', describeFailure(result, 'recycleBinLoadFailed'));
            return;
        }
        const list = Array.isArray(result?.entries) ? result.entries : (Array.isArray(result) ? result : []);
        entries.value = list;
        emit('count-change', list.length);
        const serverRetention = Number(result?.defaultRetentionDays);
        if (Number.isFinite(serverRetention) && serverRetention > 0) retentionDays.value = serverRetention;
    } catch (error) {
        showNotice('error', t('recycleBinLoadFailed', { message: error?.message || String(error || '') }));
    } finally {
        loading.value = false;
    }
}

async function restoreEntry(entry) {
    if (!entry || busy.value || restoringIds.has(entry.id)) return;
    restoringIds.add(entry.id);
    busy.value = true;
    clearNotice();
    try {
        const result = await invokeRecycleBin('restoreRecycledProfile', 'restore-recycled-profile', entry.id);
        if (!result || result.success === false) {
            showNotice('error', describeFailure(result, 'recycleBinRestoreFailed'));
            const failureCode = String(result?.code || '');
            if (failureCode === 'PROFILE_LIMIT_EXCEEDED' || AUTH_CODE_KEYS[failureCode]) {
                emit('guard-blocked', result);
            }
            return;
        }
        entries.value = entries.value.filter((item) => item.id !== entry.id);
        emit('count-change', entries.value.length);
        showNotice('success', t('recycleBinRestoreSuccess'));
        emit('restored', result.profile || null);
        emit('changed');
    } catch (error) {
        showNotice('error', t('recycleBinRestoreFailed', { message: error?.message || String(error || '') }));
    } finally {
        restoringIds.delete(entry.id);
        busy.value = false;
    }
}

async function purgeEntry(id) {
    if (!id || busy.value) return;
    busy.value = true;
    purgingIds.add(id);
    clearNotice();
    try {
        const result = await invokeRecycleBin('purgeRecycledProfile', 'purge-recycled-profile', id);
        if (!result || result.success === false) {
            showNotice('error', describeFailure(result, 'recycleBinPurgeFailed'));
            return;
        }
        entries.value = entries.value.filter((item) => item.id !== id);
        emit('count-change', entries.value.length);
        showNotice('success', t('recycleBinPurgeSuccess'));
        emit('changed');
    } catch (error) {
        showNotice('error', t('recycleBinPurgeFailed', { message: error?.message || String(error || '') }));
    } finally {
        purgingIds.delete(id);
        busy.value = false;
    }
}

async function emptyAll() {
    if (busy.value) return;
    busy.value = true;
    clearNotice();
    try {
        const result = await invokeRecycleBin('emptyRecycleBin', 'empty-recycle-bin');
        if (!result || result.success === false) {
            showNotice('error', describeFailure(result, 'recycleBinEmptyFailed'));
            await loadEntries();
            return;
        }
        entries.value = [];
        emit('count-change', 0);
        showNotice('success', t('recycleBinEmptySuccess'));
        emit('changed');
    } catch (error) {
        showNotice('error', t('recycleBinEmptyFailed', { message: error?.message || String(error || '') }));
    } finally {
        busy.value = false;
    }
}

function requestPurgeConfirm(entry) {
    if (!entry || busy.value) return;
    confirmState.value = {
        type: 'purge',
        entryId: entry.id,
        entryName: entry.name || entry.id,
        title: t('recycleBinConfirmPurgeTitle'),
        description: t('recycleBinConfirmPurgeDesc', { name: entry.name || entry.id }),
        confirmLabel: t('recycleBinConfirmPurgeAction')
    };
}

function requestEmptyConfirm() {
    if (busy.value || entries.value.length === 0) return;
    confirmState.value = {
        type: 'empty',
        title: t('recycleBinConfirmEmptyTitle'),
        description: t('recycleBinConfirmEmptyDesc', { count: entries.value.length }),
        confirmLabel: t('recycleBinConfirmEmptyAction')
    };
}

function cancelConfirm() {
    if (busy.value) return;
    confirmState.value = null;
}

async function executeConfirm() {
    const pending = confirmState.value;
    if (!pending || busy.value) return;
    confirmState.value = null;
    if (pending.type === 'purge') {
        await purgeEntry(pending.entryId);
        return;
    }
    if (pending.type === 'empty') await emptyAll();
}

function close() {
    if (busy.value) return;
    confirmState.value = null;
    emit('update:visible', false);
    emit('close');
}

function handleOverlayClick() {
    if (busy.value || confirmState.value) return;
    close();
}

function handleKeydown(event) {
    if (!props.visible || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (busy.value) return;
    if (confirmState.value) {
        confirmState.value = null;
        return;
    }
    close();
}

watch(() => props.visible, (isVisible) => {
    if (isVisible) {
        clearNotice();
        loadEntries();
        return;
    }
    confirmState.value = null;
});

onMounted(() => {
    window.addEventListener('keydown', handleKeydown, true);
    if (props.visible) loadEntries();
});

onUnmounted(() => {
    window.removeEventListener('keydown', handleKeydown, true);
});

defineExpose({ reload: loadEntries, refresh: loadEntries });
</script>

<style scoped>
.recycle-bin-overlay {
    z-index: 2700;
}

.recycle-bin-modal {
    position: relative;
    width: min(780px, calc(100vw - 32px));
    max-height: calc(100vh - var(--titlebar-height) - 32px);
    padding: 0;
}

.recycle-bin-header {
    padding: 16px 18px 12px;
    margin-bottom: 0;
    border-bottom: 0;
}

.recycle-bin-heading {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
}

.recycle-bin-mark {
    width: 32px;
    height: 32px;
    flex: 0 0 32px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    font-weight: 700;
    color: var(--warning);
    background: var(--warning-soft);
    border: 1px solid var(--warning-soft);
    border-radius: 10px;
}

.recycle-bin-title-group {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex-wrap: wrap;
}

.recycle-bin-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--text-primary);
}

.recycle-bin-count {
    padding: 3px 8px;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.2;
    color: var(--text-secondary);
    background: var(--chip-neutral-bg);
    border-radius: 999px;
}

.recycle-bin-header-actions {
    display: flex;
    align-items: center;
    gap: 8px;
}

.recycle-bin-ghost {
    color: var(--text-secondary);
    background: transparent;
    border-color: var(--border);
}

.recycle-bin-danger {
    color: var(--danger);
    background: var(--danger-soft);
    border-color: var(--danger-soft);
}

.recycle-bin-danger:hover:not(:disabled) {
    color: var(--danger);
    background: var(--danger-soft);
    border-color: var(--danger);
}

.recycle-bin-subtitle {
    margin: 0;
    padding: 0 18px 12px;
    font-size: 12px;
    line-height: 1.55;
    color: var(--text-secondary);
}

.recycle-bin-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 18px;
    background: var(--surface-hover);
    border-top: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
}

.recycle-bin-security {
    font-size: 11px;
    line-height: 1.5;
    color: var(--text-muted);
}

.recycle-bin-empty-action {
    flex-shrink: 0;
}

.recycle-bin-notice {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    margin: 12px 18px 0;
    padding: 9px 12px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--text-primary);
    background: var(--surface-hover);
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
}

.recycle-bin-notice.tone-success {
    color: var(--success);
    background: var(--success-soft);
    border-color: var(--success-soft);
}

.recycle-bin-notice.tone-error {
    color: var(--danger);
    background: var(--danger-soft);
    border-color: var(--danger-soft);
}

.recycle-bin-notice-text {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
}

.recycle-bin-notice-close {
    width: 22px;
    height: 22px;
    padding: 0;
    flex: 0 0 22px;
    color: inherit;
    background: transparent;
    border-color: transparent;
}

.recycle-bin-body {
    padding: 14px 18px 18px;
    overflow-y: auto;
}

.recycle-bin-state {
    padding: 40px 0;
    text-align: center;
    font-size: 12px;
    color: var(--text-secondary);
}

.recycle-bin-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 46px 16px;
    text-align: center;
}

.recycle-bin-empty-mark {
    width: 46px;
    height: 46px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 20px;
    color: var(--accent);
    background: var(--accent-soft);
    border: 1px solid var(--accent-border);
    border-radius: 14px;
}

.recycle-bin-empty-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-primary);
}

.recycle-bin-empty-desc {
    max-width: 420px;
    font-size: 12px;
    line-height: 1.55;
    color: var(--text-secondary);
}

.recycle-bin-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.recycle-bin-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 12px 14px;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-smooth), border-color var(--motion-fast) var(--ease-smooth);
}

.recycle-bin-card:hover {
    background: var(--surface-hover);
    border-color: var(--border-strong);
}

.recycle-bin-card-main {
    display: flex;
    flex-direction: column;
    gap: 7px;
    min-width: 0;
    flex: 1;
}

.recycle-bin-card-head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex-wrap: wrap;
}

.recycle-bin-name {
    max-width: 100%;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.recycle-bin-id {
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--text-muted);
}

.recycle-bin-days {
    padding: 2px 8px;
    font-size: 10.5px;
    font-weight: 600;
    line-height: 1.4;
    color: var(--chip-neutral-text);
    background: var(--chip-neutral-bg);
    border-radius: 999px;
    white-space: nowrap;
}

.recycle-bin-days.urgent {
    color: var(--warning);
    background: var(--warning-soft);
}

.recycle-bin-meta {
    display: flex;
    align-items: center;
    gap: 6px 14px;
    flex-wrap: wrap;
    min-width: 0;
}

.recycle-bin-meta-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    font-size: 11.5px;
    color: var(--text-secondary);
}

.recycle-bin-meta-label {
    color: var(--text-muted);
}

.recycle-bin-meta-value {
    min-width: 0;
    overflow-wrap: anywhere;
}

.recycle-bin-meta-value.mono {
    font-family: var(--font-mono);
    font-size: 11px;
}

.recycle-bin-tags {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
}

.recycle-bin-tag {
    padding: 2px 7px;
    font-size: 10.5px;
    line-height: 1.4;
    color: var(--tag-text);
    background: var(--tag-bg);
    border: 1px solid var(--tag-border);
    border-radius: 999px;
}

.recycle-bin-card-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
}

.recycle-bin-restore {
    min-width: 74px;
}

.recycle-bin-confirm-layer {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: var(--overlay-bg);
    border-radius: inherit;
}

.recycle-bin-confirm {
    width: min(420px, 100%);
    padding: 20px 22px;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
    box-shadow: var(--shadow-pop);
}

.recycle-bin-confirm-title {
    margin: 0 0 8px;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-primary);
}

.recycle-bin-confirm-desc {
    margin: 0 0 16px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

.recycle-bin-confirm-actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
}

@media (max-width: 640px) {
    .recycle-bin-toolbar {
        flex-direction: column;
        align-items: stretch;
    }

    .recycle-bin-card {
        flex-direction: column;
        align-items: stretch;
    }

    .recycle-bin-card-actions {
        justify-content: flex-end;
    }
}
</style>
