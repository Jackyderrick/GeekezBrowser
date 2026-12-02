<template>
    <div id="exportModal" class="modal-overlay" style="z-index: 2200;" @mousedown.self="uiStore.closeExportModal()">
        <div class="modal-content">
            <div class="modal-header">
                <span>{{ t('exportTitle') }}</span>
                <span style="cursor:pointer" @click="uiStore.closeExportModal()">✕</span>
            </div>
            <div class="export-option" @click="uiStore.openExportSelectModal('full-backup')">
                <div>
                    <div class="export-title">{{ t('expFullBackup') }}</div>
                    <div class="export-desc">{{ t('expFullBackupDesc') }}</div>
                </div>
                <span class="export-badge">{{ t('exportBadgeEncrypted') }}</span>
            </div>
            <div class="export-option" @click="uiStore.openExportSelectModal('profiles')">
                <div>
                    <div class="export-title">{{ t('expLightConfig') }}</div>
                    <div class="export-desc">{{ t('expLightConfigDesc') }}</div>
                </div>
                <span class="export-badge light">{{ t('exportBadgePlain') }}</span>
            </div>
        </div>
    </div>
</template>

<script setup>
import { useUIStore } from '../store/useUIStore';

const uiStore = useUIStore();
const t = (key) => (window.t ? window.t(key) : key);
</script>

<style scoped>
.export-badge {
    padding: 2px 8px;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--accent);
    background: var(--accent-soft);
    border-radius: 4px;
}

.export-badge.light {
    color: var(--text-secondary);
    background: var(--tag-bg);
}
</style>
