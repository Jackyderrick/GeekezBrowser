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
            :title="busy ? $t('batchBarBusyHint') : undefined"
        >
            <div class="batch-bar-info">
                <span class="batch-bar-count" aria-hidden="true">{{ selectedCount }}</span>
                <div class="batch-bar-copy">
                    <span class="batch-bar-title">{{ $t('batchBarSelected').replace('{count}', String(selectedCount)) }}</span>
                    <span v-if="runningCount > 0" class="batch-bar-sub">{{ $t('batchBarRunningHint').replace('{count}', String(runningCount)) }}</span>
                </div>
                <slot name="extra-info" :selected-count="selectedCount" :running-count="runningCount" :busy="busy"></slot>
                <button
                    class="batch-bar-clear"
                    type="button"
                    data-action="batch-clear"
                    :disabled="busy"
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
                    :busy="busy"
                ></slot>
                <button
                    class="batch-bar-btn primary"
                    type="button"
                    data-action="batch-launch"
                    :disabled="busy || launchDisabled || selectedCount === 0"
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
                    :disabled="busy || stopDisabled || !isRunningAny || isLaunchingAny"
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
                    data-action="batch-export-cookies"
                    :disabled="busy || exportDisabled"
                    @click="emit('export-cookies')"
                >
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M12 4v10" />
                        <path d="m8 10 4 4 4-4" />
                        <path d="M5 18h14" />
                    </svg>
                    <span>{{ $t('batchBarExportCookies') }}</span>
                </button>
                <button
                    class="batch-bar-btn danger"
                    type="button"
                    data-action="batch-delete"
                    :disabled="busy || deleteDisabled"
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
</template>

<script setup>
defineProps({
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

const emit = defineEmits(['clear', 'launch', 'stop', 'export-cookies', 'delete']);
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
</style>
