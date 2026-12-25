<template>
    <div id="confirmModal" class="modal-overlay confirm-overlay" :class="{ active: uiStore.confirmModalVisible }">
        <div class="modal-content confirm-modal-content ui-modal-shell">
            <h4 class="confirm-title">{{ uiStore.confirmMsg }}</h4>
            <div
                v-if="uiStore.confirmNotes"
                v-html="uiStore.confirmNotes"
                class="confirm-notes">
            </div>
            <div class="modal-footer confirm-footer">
                <button class="outline" @click="uiStore.handleConfirm(false)">{{ uiStore.confirmCancelText || $t('cancel') }}</button>
                <button class="primary" @click="uiStore.handleConfirm(true)">{{ uiStore.confirmOkText || $t('ok') }}</button>
            </div>
        </div>
    </div>
</template>

<script setup>
import { onMounted, onUnmounted } from 'vue';
import { useUIStore } from '../store/useUIStore';

const uiStore = useUIStore();

const handleKeydown = (event) => {
    if (!uiStore.confirmModalVisible) return;
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    uiStore.handleConfirm(false);
};

onMounted(() => {
    window.addEventListener('keydown', handleKeydown, true);
});

onUnmounted(() => {
    window.removeEventListener('keydown', handleKeydown, true);
});
</script>

<style scoped>
#confirmModal .confirm-modal-content {
    width: min(440px, calc(100vw - 32px));
    min-width: min(320px, calc(100vw - 32px));
    max-width: calc(100vw - 32px);
    padding: 20px 22px;
}

.confirm-title {
    margin: 0 0 14px;
    text-align: center;
    line-height: 1.4;
    color: var(--text-primary);
}

.confirm-notes {
    max-height: min(32vh, 220px);
    margin-bottom: 16px;
    padding: 10px 12px;
    overflow-y: auto;
    font-size: 13px;
    line-height: 1.55;
    text-align: left;
    color: var(--text-secondary);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
}

.confirm-footer {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 10px;
    margin-top: 4px;
    padding-top: 0;
    border-top: 0;
    text-align: right;
}

.confirm-footer button {
    min-width: 92px;
}

@media (max-width: 540px) {
    .confirm-footer {
        flex-wrap: wrap;
    }

    .confirm-footer button {
        flex: 1 1 120px;
        max-width: 180px;
    }
}
</style>
