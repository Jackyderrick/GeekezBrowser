<template>
    <div id="progressModal" class="modal-overlay progress-overlay" :class="{ active: uiStore.progressModalVisible }" @mousedown.stop>
        <div class="modal-content launch-progress-modal">
            <div class="launch-progress-topline" :data-task="taskKey">
                <span class="launch-progress-pulse"></span>
                <span>{{ taskLabel }}</span>
            </div>

            <div class="launch-progress-title">
                {{ uiStore.progressTitle }}
            </div>

            <div v-if="uiStore.progressProfileName" class="launch-progress-profile">
                {{ uiStore.progressProfileName }}
            </div>

            <div v-if="uiStore.progressTotalSteps > 0" class="launch-progress-step">
                {{ t('launchingStepLabel') }}
                {{ uiStore.progressStep }}/{{ uiStore.progressTotalSteps }}
            </div>

            <div class="launch-progress-bar">
                <div :style="{ width: uiStore.progressPercent + '%' }" class="launch-progress-fill"></div>
            </div>

            <div class="launch-progress-meta">
                <span class="launch-progress-message">{{ uiStore.progressMessage || '...' }}</span>
                <span class="launch-progress-percent">{{ uiStore.progressPercent }}%</span>
            </div>

            <p class="launch-progress-warn">
                {{ uiStore.progressWarn }}
            </p>
        </div>
    </div>
</template>

<script setup>
import { computed } from 'vue';
import { useUIStore } from '../store/useUIStore';
const uiStore = useUIStore();
const t = (key) => window.t ? window.t(key) : key;

const taskKey = computed(() => {
    const rawTask = String(uiStore.progressTask || '').toLowerCase();
    if (['launch', 'import', 'export', 'batch'].includes(rawTask)) return rawTask;
    const title = String(uiStore.progressTitle || '');
    if (title && title === t('importingMsg')) return 'import';
    if (title && title === t('exportingMsg')) return 'export';
    if (/导入|恢复备份|Restoring/i.test(title)) return 'import';
    if (/导出|Preparing Backup|Export/i.test(title)) return 'export';
    if (/批量|batch/i.test(title)) return 'batch';
    return 'launch';
});

const taskLabel = computed(() => {
    const suffix = taskKey.value.charAt(0).toUpperCase() + taskKey.value.slice(1);
    const key = `progressTask${suffix}`;
    const translated = t(key);
    if (translated && translated !== key) return translated;
    const fallbacks = {
        launch: t('launchingStatus'),
        import: 'Importing',
        export: 'Exporting',
        batch: 'Batch processing'
    };
    return fallbacks[taskKey.value] || t('launchingStatus');
});
</script>

<style scoped>
.progress-overlay {
    z-index: 2500;
}

.launch-progress-title {
    margin-bottom: 8px;
    font-size: 16px;
    font-weight: 600;
    color: var(--accent);
}

.launch-progress-modal {
    width: min(420px, calc(100vw - 32px));
    text-align: center;
    padding: 26px 24px 22px;
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
    background: var(--card-bg);
    box-shadow: 0 20px 48px rgba(29, 33, 41, 0.16);
}

.launch-progress-topline {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
    padding: 5px 10px;
    border-radius: 999px;
    color: var(--text-secondary);
    font-size: 11px;
    letter-spacing: 0.6px;
    text-transform: uppercase;
    background: var(--canvas);
    border: 1px solid var(--border);
}

.launch-progress-pulse {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #f39c12;
    box-shadow: 0 0 0 rgba(243, 156, 18, 0.45);
    animation: launchPulse 1.4s ease-in-out infinite;
}

.launch-progress-profile {
    margin-bottom: 12px;
    color: var(--text-primary);
    font-size: 13px;
    font-weight: 600;
    word-break: break-word;
}

.launch-progress-step {
    margin-bottom: 12px;
    color: var(--text-secondary);
    font-size: 12px;
}

.launch-progress-bar {
    width: 100%;
    background: var(--canvas);
    height: 8px;
    border-radius: 999px;
    overflow: hidden;
    margin: 0 0 14px;
    border: 1px solid var(--border);
}

.launch-progress-fill {
    height: 100%;
    border-radius: inherit;
    transition: width 0.25s ease;
    background: var(--accent);
}

.launch-progress-meta {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 12px;
    color: var(--text-secondary);
    margin-bottom: 14px;
    text-align: left;
}

.launch-progress-message {
    flex: 1;
}

.launch-progress-percent {
    font-weight: 700;
    color: var(--accent);
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.launch-progress-warn {
    margin: 0;
    padding: 10px 12px;
    border-radius: 10px;
    font-size: 12px;
    line-height: 1.5;
    color: #9A5B13;
    background: var(--warning-soft);
    border: 1px solid #FFE0B2;
}

@keyframes launchPulse {
    0% {
        transform: scale(0.92);
        box-shadow: 0 0 0 0 rgba(243, 156, 18, 0.38);
    }
    70% {
        transform: scale(1);
        box-shadow: 0 0 0 9px rgba(243, 156, 18, 0);
    }
    100% {
        transform: scale(0.92);
        box-shadow: 0 0 0 0 rgba(243, 156, 18, 0);
    }
}
</style>
