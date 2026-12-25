<template>
    <Transition name="batch-bar">
        <footer
            v-if="selectedCount > 0"
            class="batch-action-bar"
            role="toolbar"
            data-component="batch-action-bar"
            :data-selected-count="selectedCount"
            :data-running-count="runningCount"
            :aria-label="$t('batchBarAriaLabel')"
            :title="isBusy ? $t('batchBarBusyHint') : undefined"
        >
            <div class="batch-bar-info">
                <span class="batch-bar-count" aria-hidden="true">{{ selectedCount }}</span>
                <div class="batch-bar-copy">
                    <span class="batch-bar-title">{{ $t('batchBarSelected').replace('{count}', String(selectedCount)) }}</span>
                    <span v-if="runningCount > 0" class="batch-bar-sub">{{ $t('batchBarRunningHint').replace('{count}', String(runningCount)) }}</span>
                </div>
                <slot name="extra-info" :selected-count="selectedCount" :running-count="runningCount" :busy="isBusy"></slot>
                <button
                    class="batch-bar-clear"
                    type="button"
                    data-action="batch-clear"
                    :disabled="isBusy"
                    @click="emit('clear')"
                >
                    {{ $t('batchBarClear') }}
                </button>
            </div>

            <span class="batch-bar-divider" aria-hidden="true"></span>

            <div class="batch-bar-actions">
                <slot
                    name="extra-actions"
                    :selected-count="selectedCount"
                    :is-running-any="isRunningAny"
                    :is-launching-any="isLaunchingAny"
                    :running-count="runningCount"
                    :busy="isBusy"
                ></slot>
                <button
                    class="batch-bar-btn primary"
                    type="button"
                    data-action="batch-launch"
                    :disabled="isBusy || launchDisabled || selectedCount === 0"
                    @click="emit('launch')"
                >
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M8 5.5v13l11-6.5-11-6.5Z" />
                    </svg>
                    <span>{{ $t('batchBarLaunch') }}</span>
                </button>
                <button
                    class="batch-bar-btn"
                    type="button"
                    data-action="batch-stop"
                    :disabled="isBusy || stopDisabled || !isRunningAny || isLaunchingAny"
                    @click="emit('stop')"
                >
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <rect x="6" y="6" width="12" height="12" rx="2" />
                    </svg>
                    <span>{{ $t('batchBarStop') }}</span>
                </button>
                <button
                    class="batch-bar-btn"
                    type="button"
                    data-action="batch-change-proxy"
                    :disabled="isBusy"
                    @click="openProxyPanel"
                >
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M3 12h18" />
                        <path d="M12 3c2.8 2.6 4.2 5.6 4.2 9s-1.4 6.4-4.2 9c-2.8-2.6-4.2-5.6-4.2-9S9.2 5.6 12 3Z" />
                    </svg>
                    <span>{{ $t('batchOpsProxyAction') }}</span>
                </button>
                <button
                    class="batch-bar-btn"
                    type="button"
                    data-action="batch-change-tags"
                    :disabled="isBusy"
                    @click="openTagPanel"
                >
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M4 6h16" />
                        <path d="M4 12h10" />
                        <path d="M4 18h7" />
                        <path d="m17 15 2 2 3-4" />
                    </svg>
                    <span>{{ $t('batchOpsTagAction') }}</span>
                </button>
                <button
                    class="batch-bar-btn"
                    type="button"
                    data-action="batch-export-cookies"
                    :disabled="isBusy || exportDisabled"
                    @click="handleExportCookies"
                >
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M12 4v10" />
                        <path d="m8 10 4 4 4-4" />
                        <path d="M5 18h14" />
                    </svg>
                    <span>{{ $t('batchBarExportCookies') }}</span>
                </button>
                <button
                    class="batch-bar-btn"
                    type="button"
                    data-action="batch-stop-all"
                    :disabled="isBusy || profileStore.runningIds.length === 0"
                    @click="handleStopAll"
                >
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <rect x="4" y="6" width="16" height="12" rx="2" />
                        <path d="M9 10v4M15 10v4" />
                    </svg>
                    <span>{{ $t('batchOpsStopAll') }}</span>
                </button>
                <button
                    class="batch-bar-btn danger"
                    type="button"
                    data-action="batch-delete"
                    :disabled="isBusy || deleteDisabled"
                    @click="emit('delete')"
                >
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M4 7h16" />
                        <path d="M9 7V5h6v2" />
                        <path d="M6.5 7 7.4 19h9.2L17.5 7" />
                    </svg>
                    <span>{{ $t('batchBarDelete') }}</span>
                </button>
            </div>
        </footer>
    </Transition>

    <teleport to="body">
        <div v-if="proxyPanelVisible" class="batch-ops-overlay" @click.self="closePanels">
            <div class="batch-ops-panel" role="dialog" aria-modal="true" :aria-label="$t('batchOpsProxyTitle')" data-component="batch-proxy-panel">
                <div class="batch-ops-head">
                    <span class="batch-ops-title">{{ $t('batchOpsProxyTitle') }}</span>
                    <button class="batch-ops-close" type="button" :aria-label="$t('batchOpsCancel')" @click="closePanels">×</button>
                </div>
                <p class="batch-ops-hint">{{ $t('batchOpsProxyHint') }}</p>
                <p v-if="runningSelectedCount > 0" class="batch-ops-warning" data-hint="batch-proxy-running-skip">{{ $t('batchOpsProxyRunningSkip').replace('{count}', String(runningSelectedCount)) }}</p>
                <div class="batch-ops-list">
                    <label class="batch-ops-option" :class="{ active: selectedProxyKey === '__direct__' }">
                        <input v-model="selectedProxyKey" type="radio" name="batch-proxy-option" value="__direct__">
                        <span class="batch-ops-option-name">{{ $t('batchOpsProxyDirect') }}</span>
                    </label>
                    <label v-for="node in proxyNodes" :key="node.id" class="batch-ops-option" :class="{ active: selectedProxyKey === node.id }">
                        <input v-model="selectedProxyKey" type="radio" name="batch-proxy-option" :value="node.id">
                        <span class="batch-ops-option-name" :title="node.url">{{ node.remark || node.url }}</span>
                        <span v-if="nodeLatencyText(node)" class="batch-ops-latency" :class="nodeLatencyState(node)">{{ nodeLatencyText(node) }}</span>
                    </label>
                    <p v-if="proxyNodes.length === 0" class="batch-ops-empty">{{ $t('batchOpsProxyNoNodes') }}</p>
                </div>
                <div class="batch-ops-foot">
                    <button class="outline" type="button" :disabled="isBusy" @click="closePanels">{{ $t('batchOpsCancel') }}</button>
                    <button class="primary" type="button" data-action="batch-proxy-apply" :disabled="isBusy" @click="applyProxy">{{ isBusy ? $t('batchOpsBusy') : $t('batchOpsProxyApply') }}</button>
                </div>
            </div>
        </div>

        <div v-if="tagPanelVisible" class="batch-ops-overlay" @click.self="closePanels">
            <div class="batch-ops-panel" role="dialog" aria-modal="true" :aria-label="$t('batchOpsTagTitle')" data-component="batch-tag-panel">
                <div class="batch-ops-head">
                    <span class="batch-ops-title">{{ $t('batchOpsTagTitle') }}</span>
                    <button class="batch-ops-close" type="button" :aria-label="$t('batchOpsCancel')" @click="closePanels">×</button>
                </div>
                <p class="batch-ops-hint">{{ $t('batchOpsTagHint') }}</p>
                <input v-model="tagInput" type="text" class="batch-ops-input" :placeholder="$t('batchOpsTagPlaceholder')">
                <div class="batch-ops-modes">
                    <label class="batch-ops-mode" :class="{ active: tagMode === 'add' }">
                        <input v-model="tagMode" type="radio" name="batch-tag-mode" value="add">
                        <span>{{ $t('batchOpsTagModeAdd') }}</span>
                    </label>
                    <label class="batch-ops-mode" :class="{ active: tagMode === 'replace' }">
                        <input v-model="tagMode" type="radio" name="batch-tag-mode" value="replace">
                        <span>{{ $t('batchOpsTagModeReplace') }}</span>
                    </label>
                </div>
                <div v-if="existingTags.length > 0" class="batch-ops-suggestions">
                    <button v-for="tag in existingTags" :key="tag" class="batch-ops-suggestion" type="button" @click="appendTagSuggestion(tag)">{{ tag }}</button>
                </div>
                <div class="batch-ops-foot">
                    <button class="outline" type="button" :disabled="isBusy" @click="closePanels">{{ $t('batchOpsCancel') }}</button>
                    <button class="primary" type="button" data-action="batch-tag-apply" :disabled="isBusy" @click="applyTags">{{ isBusy ? $t('batchOpsBusy') : $t('batchOpsTagApply') }}</button>
                </div>
            </div>
        </div>
    </teleport>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProxyStore } from '../store/useProxyStore';
import { useProfileStore, normalizeTagInput, resolveProxyLatencyState } from '../store/useProfileStore';

const props = defineProps({
    selectedCount: { type: Number, default: 0 },
    isRunningAny: { type: Boolean, default: false },
    isLaunchingAny: { type: Boolean, default: false },
    runningCount: { type: Number, default: 0 },
    busy: { type: Boolean, default: false },
    launchDisabled: { type: Boolean, default: false },
    stopDisabled: { type: Boolean, default: false },
    exportDisabled: { type: Boolean, default: false },
    deleteDisabled: { type: Boolean, default: false }
});

const emit = defineEmits(['clear', 'launch', 'stop', 'delete']);

const uiStore = useUIStore();
const proxyStore = useProxyStore();
const profileStore = useProfileStore();

const translate = (key) => (window.t ? window.t(key) : key);

const localBusy = ref(false);
const proxyPanelVisible = ref(false);
const tagPanelVisible = ref(false);
const selectedProxyKey = ref('__direct__');
const tagInput = ref('');
const tagMode = ref('add');

const isBusy = computed(() => Boolean(props.busy) || localBusy.value);
const runningSelectedCount = computed(() => profileStore.selectedIds.filter(id => profileStore.isRunning(id)).length);
const proxyNodes = computed(() => (proxyStore.settings.preProxies || []).filter(node => node && node.id));
const existingTags = computed(() => profileStore.availableTags);

function nodeLatencyState(node) {
    return resolveProxyLatencyState(node);
}

function nodeLatencyText(node) {
    const state = resolveProxyLatencyState(node);
    if (state === 'ok') return translate('listUxProxyLatencyOk').replace('{latency}', String(Math.round(Number(node.latency))));
    if (state === 'failed') return translate('listUxProxyLatencyFailed');
    if (state === 'untested') return translate('listUxProxyLatencyUntested');
    return '';
}

function openProxyPanel() {
    if (isBusy.value) return;
    selectedProxyKey.value = '__direct__';
    tagPanelVisible.value = false;
    proxyPanelVisible.value = true;
}

function openTagPanel() {
    if (isBusy.value) return;
    tagInput.value = '';
    tagMode.value = 'add';
    proxyPanelVisible.value = false;
    tagPanelVisible.value = true;
}

function closePanels() {
    if (isBusy.value) return;
    proxyPanelVisible.value = false;
    tagPanelVisible.value = false;
}

function appendTagSuggestion(tag) {
    const current = normalizeTagInput(tagInput.value);
    if (!current.includes(tag)) current.push(tag);
    tagInput.value = current.join(', ');
}

function downloadCookieBundle(bundle) {
    const content = JSON.stringify(bundle, null, 2);
    const blobUrl = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = `waimao-cookies-${Date.now()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(blobUrl);
}

async function handleExportCookies() {
    if (isBusy.value) return;
    const ids = [...profileStore.selectedIds];
    if (ids.length === 0) return;
    localBusy.value = true;
    try {
        const result = await profileStore.exportSelectedCookies(ids, 'json');
        if (result.succeededIds.length > 0) downloadCookieBundle(result.bundle);
        const message = translate('batchOpsExportDone')
            .replace('{ok}', String(result.succeededIds.length))
            .replace('{failed}', String(result.failedItems.length));
        if (result.failedItems.length > 0) {
            const detail = result.failedItems.slice(0, 8).map(item =>
                translate('batchOpsExportFailedItem')
                    .replace('{name}', item.name)
                    .replace('{reason}', item.message || translate('batchOpsExportFailed'))
            ).join('\n');
            uiStore.showAlert({
                message: result.succeededIds.length > 0 ? message : translate('batchOpsExportNoFile'),
                detail,
                kind: result.succeededIds.length > 0 ? 'warning' : 'error'
            });
            return;
        }
        uiStore.showAlert({ message, kind: 'success' });
    } catch (error) {
        uiStore.showAlert({ message: `${translate('cookieExportFailed')} ${error?.message || error}`, kind: 'error' });
    } finally {
        localBusy.value = false;
    }
}

async function applyProxy() {
    if (isBusy.value) return;
    const ids = [...profileStore.selectedIds];
    if (ids.length === 0) return;
    const selectedNode = proxyNodes.value.find(node => node.id === selectedProxyKey.value);
    const nextProxyStr = selectedProxyKey.value === '__direct__' ? '' : String(selectedNode?.url || '').trim();
    if (selectedProxyKey.value !== '__direct__' && !nextProxyStr) return;
    localBusy.value = true;
    try {
        const result = await profileStore.batchUpdateProxy(ids, nextProxyStr);
        proxyPanelVisible.value = false;
        if (result.updatedIds.length === 0 && result.failedItems.length === 0) {
            uiStore.showAlert({ message: translate('batchOpsProxyNoneUpdatable'), kind: 'info' });
            return;
        }
        const message = translate('batchOpsProxyDone')
            .replace('{updated}', String(result.updatedIds.length))
            .replace('{skipped}', String(result.skippedRunningIds.length));
        if (result.failedItems.length > 0) {
            const detail = result.failedItems.slice(0, 6).map(item =>
                translate('batchOpsProxyUpdateFailed').replace('{reason}', `${item.name}: ${item.message}`)
            ).join('\n');
            uiStore.showAlert({
                message: `${message} · ${translate('batchOpsProxyFailed').replace('{count}', String(result.failedItems.length))}`,
                detail,
                kind: 'warning'
            });
            return;
        }
        uiStore.showAlert({ message, kind: 'success' });
    } catch (error) {
        uiStore.showAlert({ message: translate('batchOpsProxyUpdateFailed').replace('{reason}', error?.message || String(error)), kind: 'error' });
    } finally {
        localBusy.value = false;
    }
}

async function applyTags() {
    if (isBusy.value) return;
    const ids = [...profileStore.selectedIds];
    if (ids.length === 0) return;
    const tags = normalizeTagInput(tagInput.value);
    if (tags.length === 0) {
        uiStore.showAlert({ message: translate('batchOpsTagEmpty'), kind: 'warning' });
        return;
    }
    localBusy.value = true;
    try {
        const result = await profileStore.batchUpdateTags(ids, tags, tagMode.value);
        tagPanelVisible.value = false;
        const message = translate('batchOpsTagDone')
            .replace('{updated}', String(result.updatedIds.length))
            .replace('{failed}', String(result.failedItems.length));
        if (result.failedItems.length > 0) {
            const detail = result.failedItems.slice(0, 6).map(item =>
                translate('batchOpsTagFailed').replace('{reason}', `${item.name}: ${item.message}`)
            ).join('\n');
            uiStore.showAlert({ message, detail, kind: 'warning' });
            return;
        }
        uiStore.showAlert({ message, kind: 'success' });
    } catch (error) {
        uiStore.showAlert({ message: translate('batchOpsTagFailed').replace('{reason}', error?.message || String(error)), kind: 'error' });
    } finally {
        localBusy.value = false;
    }
}

function handleStopAll() {
    if (isBusy.value) return;
    const runningTotal = profileStore.runningIds.length;
    if (runningTotal === 0) return;
    uiStore.showConfirm(translate('listUxStopAllConfirm').replace('{count}', String(runningTotal)), async () => {
        localBusy.value = true;
        try {
            const result = await profileStore.stopAllRunningProfiles();
            uiStore.showAlert({
                message: translate('listUxStopAllDone').replace('{count}', String(result?.stoppedCount || 0)),
                kind: 'success'
            });
        } catch (error) {
            uiStore.showAlert({
                message: translate('listUxStopAllFailed').replace('{reason}', error?.message || String(error)),
                kind: 'error'
            });
        } finally {
            localBusy.value = false;
        }
    });
}
</script>

<style scoped>
.batch-action-bar {
    position: fixed;
    left: 50%;
    bottom: 20px;
    z-index: 70;
    display: flex;
    align-items: center;
    gap: 10px;
    max-width: calc(100vw - 32px);
    padding: 8px 10px 8px 12px;
    background: rgba(255, 255, 255, 0.88);
    border: 1px solid rgba(211, 217, 228, 0.92);
    border-radius: 999px;
    box-shadow: 0 14px 36px rgba(24, 29, 38, 0.16), 0 3px 10px rgba(24, 29, 38, 0.06);
    backdrop-filter: blur(18px) saturate(1.35);
    -webkit-backdrop-filter: blur(18px) saturate(1.35);
    transform: translateX(-50%);
    -webkit-app-region: no-drag;
}

.batch-bar-info {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.batch-bar-count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 24px;
    height: 24px;
    padding: 0 6px;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 11.5px;
    font-weight: 700;
    color: #FFFFFF;
    background: var(--accent);
    border-radius: 999px;
}

.batch-bar-copy {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
    line-height: 1.25;
}

.batch-bar-title {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-primary);
    white-space: nowrap;
}

.batch-bar-sub {
    font-size: 10.5px;
    color: var(--text-muted);
    white-space: nowrap;
}

.batch-bar-clear {
    height: 24px;
    padding: 0 8px;
    font-size: 11px;
    font-weight: 500;
    color: var(--accent);
    background: transparent;
    border: 1px solid transparent;
    border-radius: 999px;
    white-space: nowrap;
    transition: background-color 0.16s var(--ease-smooth), border-color 0.16s var(--ease-smooth);
}

.batch-bar-clear:hover:not(:disabled) {
    background: var(--accent-soft);
    border-color: var(--accent-border);
}

.batch-bar-divider {
    width: 1px;
    height: 22px;
    flex: 0 0 1px;
    background: var(--border);
}

.batch-bar-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
}

.batch-bar-actions::-webkit-scrollbar {
    display: none;
}

.batch-bar-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 30px;
    padding: 0 11px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--text-secondary);
    background: rgba(255, 255, 255, 0.72);
    border: 1px solid var(--border);
    border-radius: 999px;
    white-space: nowrap;
    transition: background-color 0.16s var(--ease-smooth), border-color 0.16s var(--ease-smooth), color 0.16s var(--ease-smooth), transform 0.14s var(--ease-smooth);
}

.batch-bar-btn:hover:not(:disabled) {
    color: var(--text-primary);
    background: var(--surface-hover);
    border-color: var(--border-strong);
}

.batch-bar-btn:active:not(:disabled) {
    transform: scale(0.97);
}

.batch-bar-btn.primary {
    color: #FFFFFF;
    background: var(--accent);
    border-color: var(--accent);
}

.batch-bar-btn.primary:hover:not(:disabled) {
    color: #FFFFFF;
    background: var(--accent-hover);
    border-color: var(--accent-hover);
}

.batch-bar-btn.danger {
    color: var(--danger);
    background: var(--danger-soft);
    border-color: #F9C6C0;
}

.batch-bar-btn.danger:hover:not(:disabled) {
    color: #912018;
    background: #FEE4E2;
    border-color: #F4A9A1;
}

.batch-bar-btn:disabled,
.batch-bar-clear:disabled {
    opacity: 0.48;
    cursor: not-allowed;
}

.batch-bar-enter-active,
.batch-bar-leave-active {
    transition: opacity 0.2s var(--ease-smooth), transform 0.24s var(--ease-smooth);
}

.batch-bar-enter-from,
.batch-bar-leave-to {
    opacity: 0;
    transform: translate(-50%, 14px) scale(0.98);
}

@media (max-width: 720px) {
    .batch-action-bar {
        gap: 8px;
        padding: 8px;
    }

    .batch-bar-sub {
        display: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .batch-bar-enter-active,
    .batch-bar-leave-active {
        transition: none;
    }
}

.batch-ops-overlay {
    position: fixed;
    inset: 0;
    z-index: 2400;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: rgba(15, 23, 42, 0.32);
    animation: batchOpsFadeIn 140ms var(--ease-smooth) both;
}

.batch-ops-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: min(460px, calc(100vw - 32px));
    max-height: calc(100vh - 80px);
    padding: 16px;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: 12px;
    box-shadow: var(--shadow-pop);
}

.batch-ops-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
}

.batch-ops-title {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--text-primary);
}

.batch-ops-close {
    width: 26px;
    height: 26px;
    padding: 0;
    font-size: 15px;
    color: var(--text-muted);
    background: transparent;
    border: 1px solid transparent;
    border-radius: 6px;
}

.batch-ops-close:hover:not(:disabled) {
    color: var(--text-primary);
    background: var(--surface-hover);
    border-color: var(--border);
}

.batch-ops-hint {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--text-muted);
}

.batch-ops-warning {
    margin: 0;
    padding: 7px 9px;
    font-size: 11.5px;
    line-height: 1.4;
    color: #A15C00;
    background: #FFF7E8;
    border: 1px solid #FFE0B2;
    border-radius: 7px;
}

.batch-ops-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 240px;
    overflow-y: auto;
    padding: 2px;
}

.batch-ops-option {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 7px 9px;
    font-size: 12px;
    color: var(--text-primary);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 7px;
    cursor: pointer;
}

.batch-ops-option.active {
    border-color: var(--accent-border);
    background: var(--accent-soft);
}

.batch-ops-option input {
    margin: 0;
    flex: 0 0 auto;
}

.batch-ops-option-name {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.batch-ops-latency {
    flex: 0 0 auto;
    padding: 1px 6px;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 10px;
    font-weight: 600;
    border: 1px solid var(--border);
    border-radius: 999px;
}

.batch-ops-latency.ok {
    color: #067647;
    background: #ECFDF3;
    border-color: #ABEFC6;
}

.batch-ops-latency.failed {
    color: var(--danger);
    background: var(--danger-soft);
    border-color: #FECDCA;
}

.batch-ops-latency.untested {
    color: #4E5969;
    background: #F3F5F8;
    border-color: #E5E8EF;
}

.batch-ops-empty {
    margin: 4px 0;
    font-size: 11.5px;
    color: var(--text-muted);
}

.batch-ops-input {
    height: 34px;
    padding: 0 10px;
    font-size: 12px;
    color: var(--text-primary);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 8px;
}

.batch-ops-input:focus {
    outline: none;
    border-color: var(--accent);
    background: var(--card-bg);
}

.batch-ops-modes {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}

.batch-ops-mode {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 9px;
    font-size: 11.5px;
    color: var(--text-secondary);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 999px;
    cursor: pointer;
}

.batch-ops-mode.active {
    color: var(--accent);
    font-weight: 600;
    background: var(--accent-soft);
    border-color: var(--accent-border);
}

.batch-ops-mode input {
    margin: 0;
}

.batch-ops-suggestions {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    max-height: 92px;
    overflow-y: auto;
}

.batch-ops-suggestion {
    height: 22px;
    padding: 0 7px;
    font-size: 10.5px;
    color: #475467;
    background: #F3F5F8;
    border: 1px solid var(--border);
    border-radius: 5px;
}

.batch-ops-suggestion:hover:not(:disabled) {
    color: var(--accent);
    background: var(--accent-soft);
    border-color: var(--accent-border);
}

.batch-ops-foot {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 10px;
    border-top: 1px solid var(--border);
}

.batch-ops-foot .outline,
.batch-ops-foot .primary {
    height: 30px;
    padding: 0 12px;
    font-size: 11.5px;
    font-weight: 600;
}

@keyframes batchOpsFadeIn {
    from {
        opacity: 0;
    }

    to {
        opacity: 1;
    }
}
</style>
