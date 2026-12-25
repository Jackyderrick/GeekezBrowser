<template>
    <div
        id="alertModal"
        class="modal-overlay alert-overlay"
        :class="{ active: uiStore.alertModalVisible }"
        role="alertdialog"
        aria-modal="true"
        :aria-hidden="!uiStore.alertModalVisible"
        @mousedown.self="closeAlert"
    >
        <div class="modal-content alert-modal ui-modal-shell" :class="`alert-kind-${kind}`">
            <div class="alert-head">
                <span class="alert-icon" aria-hidden="true">{{ iconGlyph }}</span>
                <div class="alert-heading">
                    <span class="alert-kind-label">{{ kindLabel }}</span>
                    <h3 v-if="uiStore.alertTitle" class="alert-title">{{ uiStore.alertTitle }}</h3>
                </div>
            </div>
            <p class="alert-message">{{ uiStore.alertMsg }}</p>
            <div v-if="uiStore.alertDetail" class="alert-detail" tabindex="0">{{ uiStore.alertDetail }}</div>
            <button
                v-if="uiStore.alertShowBtn"
                type="button"
                class="primary alert-confirm"
                data-action="alert-close"
                @click="closeAlert"
            >
                {{ $t('ok') || 'OK' }}
            </button>
        </div>
    </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted } from 'vue';
import { useUIStore } from '../store/useUIStore';

const uiStore = useUIStore();

const KIND_KEYS = {
    info: 'alertKindInfo',
    success: 'alertKindSuccess',
    warning: 'alertKindWarning',
    error: 'alertKindError'
};
const KIND_GLYPHS = {
    info: 'i',
    success: '✓',
    warning: '!',
    error: '×'
};
const KIND_FALLBACKS = {
    info: 'Notice',
    success: 'Success',
    warning: 'Warning',
    error: 'Error'
};

const kind = computed(() => (['info', 'success', 'warning', 'error'].includes(uiStore.alertKind) ? uiStore.alertKind : 'info'));
const iconGlyph = computed(() => KIND_GLYPHS[kind.value] || KIND_GLYPHS.info);
const kindLabel = computed(() => {
    const key = KIND_KEYS[kind.value] || KIND_KEYS.info;
    const translated = window.t ? window.t(key) : key;
    return translated && translated !== key ? translated : (KIND_FALLBACKS[kind.value] || KIND_FALLBACKS.info);
});

function closeAlert() {
    uiStore.closeAlertModal();
}

function handleKeydown(event) {
    if (!uiStore.alertModalVisible) return;
    if (event.key !== 'Escape' && event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    closeAlert();
}

onMounted(() => {
    window.addEventListener('keydown', handleKeydown, true);
});

onUnmounted(() => {
    window.removeEventListener('keydown', handleKeydown, true);
});
</script>

<style scoped>
.alert-overlay {
    z-index: 2600;
}

.alert-modal {
    width: min(440px, calc(100vw - 32px));
    max-height: calc(100vh - var(--titlebar-height) - 32px);
    padding: 22px 24px 20px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    text-align: center;
}

.alert-head {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
}

.alert-icon {
    width: 34px;
    height: 34px;
    flex: 0 0 34px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 17px;
    font-weight: 700;
    line-height: 1;
    border: 1px solid transparent;
    border-radius: 10px;
}

.alert-heading {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    text-align: left;
    min-width: 0;
}

.alert-kind-label {
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.6px;
    text-transform: uppercase;
    color: var(--text-muted);
}

.alert-title {
    margin: 0;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--text-primary);
    overflow-wrap: anywhere;
}

.alert-kind-info .alert-icon {
    color: var(--accent);
    background: var(--accent-soft);
    border-color: var(--accent-border);
}

.alert-kind-success .alert-icon {
    color: var(--success);
    background: var(--success-soft);
    border-color: var(--success-soft);
}

.alert-kind-warning .alert-icon {
    color: var(--warning);
    background: var(--warning-soft);
    border-color: var(--warning-soft);
}

.alert-kind-error .alert-icon {
    color: var(--danger);
    background: var(--danger-soft);
    border-color: var(--danger-soft);
}

.alert-kind-success .alert-kind-label {
    color: var(--success);
}

.alert-kind-warning .alert-kind-label {
    color: var(--warning);
}

.alert-kind-error .alert-kind-label {
    color: var(--danger);
}

.alert-message {
    margin: 0;
    width: 100%;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--text-primary);
}

.alert-detail {
    width: 100%;
    max-height: 190px;
    overflow-y: auto;
    padding: 10px 12px;
    text-align: left;
    font-family: var(--font-mono);
    font-size: 11px;
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: var(--text-secondary);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 8px;
}

.alert-confirm {
    min-width: 108px;
    margin-top: 2px;
}
</style>
