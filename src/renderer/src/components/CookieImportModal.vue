<template>
    <div v-show="uiStore.cookieImportModalVisible" class="modal-overlay" @mousedown.self="uiStore.closeCookieImportModal">
        <div class="modal-content cookie-import-modal">
            <div class="modal-header">
                <div class="cookie-import-heading">
                    <span>{{ $t('cookieImportTitle') }}</span>
                    <span class="cookie-import-target">{{ targetProfileName }}</span>
                    <span class="cookie-count-chip" :class="targetCookieCount > 0 ? 'ready' : 'empty'">
                        {{ targetCookieCount > 0 ? `${$t('cookieReady')} · ${targetCookieCount}${$t('cookieUnit')}` : $t('cookieNone') }}
                    </span>
                </div>
                <button class="cookie-import-close" :aria-label="$t('cancel')" @click="uiStore.closeCookieImportModal">✕</button>
            </div>

            <div class="modal-body">
                <p class="cookie-format-hint">{{ $t('cookieImportFormatHint') }}</p>

                <textarea
                    v-model="rawText"
                    class="cookie-raw-input"
                    rows="9"
                    spellcheck="false"
                    autocomplete="off"
                    :placeholder="$t('cookieInputPlaceholder')"
                ></textarea>

                <div class="cookie-input-toolbar">
                    <button class="outline" @click="openFilePicker">{{ $t('cookiePickFile') }}</button>
                    <button class="outline" @click="pasteFromClipboard">{{ $t('cookiePasteClipboard') }}</button>
                    <span class="cookie-input-meta">{{ rawText ? `${rawText.length} ${$t('cookieInputChars')}` : '' }}</span>
                    <input
                        ref="fileInput"
                        class="cookie-file-input"
                        type="file"
                        accept=".json,.txt,.cookies"
                        @change="loadSelectedFile"
                    >
                </div>

                <label class="cookie-field-label" for="cookie-default-url">{{ $t('cookieDefaultUrl') }}</label>
                <input
                    id="cookie-default-url"
                    v-model="defaultUrl"
                    type="text"
                    spellcheck="false"
                    autocomplete="off"
                    :placeholder="$t('cookieDefaultUrlPlaceholder')"
                >
                <p class="cookie-field-hint">{{ $t('cookieDefaultUrlHint') }}</p>

                <label class="cookie-merge-row">
                    <input v-model="mergeExisting" type="checkbox">
                    <span>{{ $t('cookieMergeExisting') }}</span>
                </label>

                <div v-if="notice.text" class="cookie-notice" :class="notice.kind" role="status">{{ notice.text }}</div>
            </div>

            <div class="modal-footer">
                <button class="outline" @click="uiStore.closeCookieImportModal">{{ $t('cancel') }}</button>
                <button :disabled="isImporting" @click="handleImport">
                    {{ isImporting ? '...' : $t('cookieImportAction') }}
                </button>
            </div>
        </div>
    </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';
import { profileService } from '../services/profile.service';

const uiStore = useUIStore();
const profileStore = useProfileStore();

const rawText = ref('');
const defaultUrl = ref('');
const mergeExisting = ref(true);
const isImporting = ref(false);
const notice = ref({ kind: '', text: '' });
const fileInput = ref(null);

const targetProfile = computed(() => {
    const snapshot = uiStore.cookieImportTargetProfile;
    if (!snapshot?.id) return null;
    const liveProfile = profileStore.profiles.find(item => item.id === snapshot.id);
    return liveProfile || snapshot;
});
const targetProfileName = computed(() => String(targetProfile.value?.name || ''));
const targetCookieCount = computed(() => Math.max(0, Number(targetProfile.value?.cookieCount) || 0));

const translate = (key) => (window.t ? window.t(key) : key);

function showNotice(kind, text) {
    notice.value = { kind, text };
}

function resetImportForm() {
    rawText.value = '';
    defaultUrl.value = String(targetProfile.value?.startupUrls?.[0] || '');
    mergeExisting.value = true;
    isImporting.value = false;
    notice.value = { kind: '', text: '' };
    if (fileInput.value) fileInput.value.value = '';
}

watch(() => uiStore.cookieImportModalVisible, (visible) => {
    if (visible) resetImportForm();
});

function openFilePicker() {
    fileInput.value?.click();
}

async function loadSelectedFile(event) {
    const selectedFile = event.target?.files?.[0];
    if (!selectedFile) return;
    try {
        const fileText = await selectedFile.text();
        rawText.value = String(fileText || '');
        showNotice('success', `${translate('cookieFileLoaded')} ${selectedFile.name}`);
    } catch (error) {
        showNotice('error', `${translate('cookieFileReadFailed')} ${error.message || error}`);
    } finally {
        event.target.value = '';
    }
}

async function pasteFromClipboard() {
    try {
        const clipboardText = await navigator.clipboard.readText();
        if (!String(clipboardText || '').trim()) {
            showNotice('error', translate('cookieClipboardEmpty'));
            return;
        }
        rawText.value = String(clipboardText);
        showNotice('success', translate('cookieClipboardLoaded'));
    } catch (error) {
        showNotice('error', `${translate('cookieClipboardFailed')} ${error.message || error}`);
    }
}

async function handleImport() {
    const profileId = String(targetProfile.value?.id || '');
    if (!profileId) {
        showNotice('error', translate('cookieImportNoTarget'));
        return;
    }
    if (!String(rawText.value || '').trim()) {
        showNotice('error', translate('cookieImportEmpty'));
        return;
    }
    isImporting.value = true;
    showNotice('', '');
    try {
        const result = await profileService.importCookies(profileId, rawText.value, defaultUrl.value.trim(), mergeExisting.value);
        await profileStore.loadProfiles();
        const importedCount = Math.max(0, Number(result?.cookieCount) || 0);
        const skippedCount = Math.max(0, Number(result?.skippedCount) || 0);
        const liveSuffix = result?.appliedToRunningProfile ? translate('cookieImportAppliedLive') : translate('cookieImportAppliedSeed');
        const importedSummary = `${translate('cookieImportedPrefix')}${importedCount}${translate('cookieImportedSuffix')}`;
        const skippedSummary = `${translate('cookieSkippedPrefix')}${skippedCount}${translate('cookieSkippedSuffix')}`;
        showNotice('success', `${importedSummary}${skippedSummary}${liveSuffix}`);
    } catch (error) {
        showNotice('error', `${translate('cookieImportFailed')} ${error.message || error}`);
    } finally {
        isImporting.value = false;
    }
}
</script>

<style scoped>
.cookie-import-modal {
    width: 620px;
}

.cookie-import-heading {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
}

.cookie-import-target {
    max-width: 200px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    font-weight: 500;
    color: var(--text-secondary);
}

.cookie-count-chip {
    flex-shrink: 0;
    padding: 3px 8px;
    border-radius: 10px;
    font-size: 11px;
    font-weight: 500;
}

.cookie-count-chip.ready {
    color: #00872B;
    background: var(--success-soft);
}

.cookie-count-chip.empty {
    color: var(--text-muted);
    background: var(--tag-bg);
}

.cookie-import-close {
    width: 26px;
    height: 26px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 14px;
}

.cookie-format-hint {
    margin: 0 0 10px;
    font-size: 11px;
    line-height: 1.6;
    color: var(--text-secondary);
}

.cookie-raw-input {
    min-height: 168px;
    resize: vertical;
    margin-bottom: 8px;
    font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
    font-size: 11px;
    line-height: 1.5;
}

.cookie-input-toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 14px;
}

.cookie-input-meta {
    margin-left: auto;
    font-size: 11px;
    color: var(--text-muted);
}

.cookie-file-input {
    display: none;
}

.cookie-field-label {
    display: block;
    margin-bottom: 6px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-secondary);
}

.cookie-field-hint {
    margin: -4px 0 12px;
    font-size: 10px;
    color: var(--text-muted);
}

.cookie-merge-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: var(--text-primary);
    cursor: pointer;
}

.cookie-merge-row input {
    width: 14px;
    height: 14px;
    margin: 0;
}

.cookie-notice {
    margin-top: 14px;
    padding: 9px 12px;
    border-radius: var(--radius-control);
    font-size: 11px;
    line-height: 1.5;
    word-break: break-word;
}

.cookie-notice.error {
    color: #B42318;
    background: var(--danger-soft);
    border: 1px solid #FBC9C2;
}

.cookie-notice.success {
    color: #00701F;
    background: var(--success-soft);
    border: 1px solid #B7EBC1;
}
</style>
