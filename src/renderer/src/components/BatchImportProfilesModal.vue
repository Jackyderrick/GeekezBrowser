<template>
    <div v-if="visible" class="modal-overlay active" data-component="batch-import-modal" @mousedown.self="closeModal">
        <div class="modal-content batch-import-modal">
            <div class="modal-header">
                <span>{{ $t('batchImportTitle') }}</span>
                <button type="button" class="batch-import-close" :aria-label="$t('batchImportClose')" @click="closeModal">✕</button>
            </div>

            <div class="modal-body batch-import-body">
                <p class="batch-import-subtitle">{{ $t('batchImportSubtitle') }}</p>

                <div class="batch-import-toolbar">
                    <button type="button" class="outline" data-action="batch-import-pick-file" @click="openFilePicker">
                        {{ $t('batchImportPickFile') }}
                    </button>
                    <input
                        ref="fileInput"
                        class="hidden-file-input"
                        type="file"
                        accept=".csv,.txt,.tsv,text/csv,text/plain"
                        @change="handleFileSelected"
                    >
                    <button type="button" class="outline" data-action="batch-import-template" @click="downloadTemplate">
                        {{ $t('batchImportDownloadTemplate') }}
                    </button>
                </div>

                <div class="form-field">
                    <label class="field-label">{{ $t('batchImportPasteLabel') }}</label>
                    <textarea
                        v-model="inputText"
                        rows="8"
                        class="batch-import-textarea"
                        spellcheck="false"
                        autocomplete="off"
                        :placeholder="$t('batchImportPlaceholder')"
                        data-field="batch-import-text"
                    ></textarea>
                    <p class="field-hint">{{ $t('batchImportFormatHint') }}</p>
                </div>

                <div class="batch-import-summary-row">
                    <span class="batch-import-summary" data-batch-import-summary="true">{{ previewSummaryText }}</span>
                </div>

                <div v-if="notice.text" class="form-notice" :class="notice.kind" role="alert">
                    <span>{{ notice.text }}</span>
                    <button v-if="notice.upgrade" type="button" class="outline notice-action" @click="openUpgradeFromNotice">{{ $t('upgradePlan') }}</button>
                </div>

                <div class="batch-import-preview-wrap">
                    <div class="batch-import-preview-title">{{ $t('batchImportPreviewTitle') }}</div>
                    <p v-if="!parsed.rows.length" class="batch-import-empty">{{ $t('batchImportEmptyHint') }}</p>
                    <div v-else class="batch-import-table-scroll">
                        <table class="batch-import-table" data-table="batch-import-preview">
                            <thead>
                                <tr>
                                    <th>{{ $t('batchImportColumnLine') }}</th>
                                    <th>{{ $t('batchImportColumnStatus') }}</th>
                                    <th>{{ $t('batchImportColumnName') }}</th>
                                    <th>{{ $t('batchImportColumnProxy') }}</th>
                                    <th>{{ $t('batchImportColumnCookies') }}</th>
                                    <th>{{ $t('batchImportColumnTags') }}</th>
                                    <th>{{ $t('batchImportColumnChangeIp') }}</th>
                                    <th>{{ $t('batchImportColumnReason') }}</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr
                                    v-for="row in parsed.rows"
                                    :key="rowKey(row)"
                                    :data-row-status="row.status"
                                    :data-row-line="row.lineNumber"
                                >
                                    <td>{{ row.lineNumber }}</td>
                                    <td>
                                        <span class="batch-status-chip" :class="row.status">
                                            {{ row.status === 'valid' ? $t('batchImportStatusValid') : $t('batchImportStatusInvalid') }}
                                        </span>
                                    </td>
                                    <td>{{ row.data.name || '-' }}</td>
                                    <td>{{ displayProxySummary(row) }}</td>
                                    <td>{{ row.preview.cookieCount }}</td>
                                    <td>{{ row.data.tags.length ? row.data.tags.join(', ') : '-' }}</td>
                                    <td>
                                        {{ row.preview.hasChangeIpUrl
                                            ? ($t('batchImportYes') + (row.preview.changeIpHost ? ` · ${row.preview.changeIpHost}` : ''))
                                            : $t('batchImportNo') }}
                                    </td>
                                    <td class="batch-import-reason">{{ rowIssueText(row) }}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>

                <div v-if="resultRows.length" class="batch-import-result" data-batch-import-result="true">
                    <div class="batch-import-preview-title">{{ $t('batchImportResultTitle') }}</div>
                    <p class="batch-import-summary">{{ resultSummaryText }}</p>
                    <div
                        v-for="(item, index) in resultRows"
                        :key="`result-${index}`"
                        class="batch-import-result-line"
                        :class="item.ok ? 'ok' : 'failed'"
                    >{{ item.text }}</div>
                </div>
            </div>

            <div class="modal-footer">
                <button type="button" class="outline" @click="closeModal">{{ $t('batchImportClose') }}</button>
                <button
                    type="button"
                    class="primary"
                    data-action="batch-import-submit"
                    :disabled="isImporting || parsed.validCount === 0"
                    @click="handleImport"
                >{{ isImporting ? $t('batchImportImporting') : translateWithParams('batchImportImportButton', { count: parsed.validCount }) }}</button>
            </div>
        </div>
    </div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { profileService } from '../services/profile.service';
import { resolveQuotaPrompt } from '../utils/cloudGuard';
import {
    buildBatchImportTemplateCsv,
    buildImportPayload,
    formatImportIssue,
    parseBatchImportText
} from '../utils/profileBatchImport';

const props = defineProps({
    visible: {
        type: Boolean,
        default: false
    }
});

const emit = defineEmits(['update:visible', 'imported']);

const uiStore = useUIStore();
const profileStore = useProfileStore();
const cloudAuthStore = useCloudAuthStore();

const inputText = ref('');
const fileInput = ref(null);
const notice = ref({ kind: '', text: '', upgrade: false });
const recommendedUpgradeOfferId = ref('');
const isImporting = ref(false);
const resultRows = ref([]);
const importResult = ref({ ok: 0, failed: 0 });

const translate = (key) => (window.t ? window.t(key) : key);

function translateWithParams(key, params) {
    let text = String(translate(key));
    Object.entries(params || {}).forEach(([name, value]) => {
        text = text.split(`{${name}}`).join(String(value));
    });
    return text;
}

const parsed = computed(() => parseBatchImportText(inputText.value));

const previewSummaryText = computed(() => {
    if (!parsed.value.totalRows) return '';
    return translateWithParams('batchImportSummary', {
        valid: parsed.value.validCount,
        invalid: parsed.value.invalidCount
    });
});

const resultSummaryText = computed(() => translateWithParams('batchImportResultSummary', {
    ok: importResult.value.ok,
    failed: importResult.value.failed
}));

function showNotice(kind, text, upgrade = false) {
    notice.value = { kind, text, upgrade };
}

function closeModal() {
    emit('update:visible', false);
}

function rowKey(row) {
    return `${row.lineNumber}-${row.data.name}`;
}

function displayProxySummary(row) {
    if (row.preview.proxySummary === 'Direct') return translate('batchImportDirect');
    return row.preview.proxySummary;
}

function rowIssueText(row) {
    const issueTexts = [];
    (row.errors || []).forEach((issue) => {
        issueTexts.push(translateWithParams('batchImportRowError', {
            line: row.lineNumber,
            reason: formatImportIssue(issue, translate)
        }));
    });
    (row.warnings || []).forEach((issue) => {
        issueTexts.push(formatImportIssue(issue, translate));
    });
    return issueTexts.length ? issueTexts.join('; ') : '-';
}

watch(() => props.visible, async (visible) => {
    if (!visible) return;
    inputText.value = '';
    notice.value = { kind: '', text: '', upgrade: false };
    recommendedUpgradeOfferId.value = '';
    isImporting.value = false;
    resultRows.value = [];
    importResult.value = { ok: 0, failed: 0 };
    if (fileInput.value) fileInput.value.value = '';
    await nextTick();
    await Promise.all([
        profileStore.loadProfiles().catch(() => {}),
        cloudAuthStore.loadPlans().catch(() => {})
    ]);
});

function openFilePicker() {
    fileInput.value?.click();
}

async function handleFileSelected(event) {
    const selectedFile = event.target?.files?.[0];
    if (!selectedFile) return;
    try {
        const rawText = String(await selectedFile.text() || '');
        inputText.value = rawText.replace(/^\uFEFF/, '');
        showNotice('success', translateWithParams('batchImportFileLoaded', { name: selectedFile.name }));
    } catch (error) {
        showNotice('error', translateWithParams('batchImportFileReadFailed', { reason: error?.message || error }));
    } finally {
        event.target.value = '';
    }
}

function downloadTemplate() {
    const csvText = buildBatchImportTemplateCsv();
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = 'batch-import-template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(objectUrl);
}

function buildQuotaPromptContext(additionalCount) {
    return {
        code: 'PROFILE_LIMIT_EXCEEDED',
        currentProfiles: profileStore.profiles.length,
        maxProfiles: Number(cloudAuthStore.maxProfiles) || 0,
        additionalCount,
        planOffers: cloudAuthStore.offers || [],
        currentPlanId: cloudAuthStore.state?.entitlement?.planId || ''
    };
}

function assertQuotaAllows(count) {
    if (!cloudAuthStore.isLoggedIn) {
        recommendedUpgradeOfferId.value = '';
        showNotice('error', translate('batchImportLoginRequired'), true);
        return false;
    }
    const limit = Number(cloudAuthStore.maxProfiles) || 0;
    if (limit > 0 && profileStore.profiles.length + count > limit) {
        const quotaPrompt = resolveQuotaPrompt(buildQuotaPromptContext(count));
        recommendedUpgradeOfferId.value = quotaPrompt.recommendedOffer?.id || '';
        let quotaText = quotaPrompt.summaryText || translate('cloudProfileLimit');
        if (quotaPrompt.recommendedOffer) {
            const recommendedText = translateWithParams('quotaUxRecommendedOffer', {
                plan: quotaPrompt.recommendedOffer.name,
                target: quotaPrompt.recommendedOffer.maxProfiles
            });
            quotaText = `${quotaText} · ${recommendedText}`;
        }
        showNotice('error', quotaText, true);
        return false;
    }
    recommendedUpgradeOfferId.value = '';
    return true;
}

function openUpgradeFromNotice() {
    cloudAuthStore.requestAccountModalTab('upgrade', recommendedUpgradeOfferId.value);
    uiStore.openCloudAccount();
}

async function importSingleRow(row) {
    const payload = buildImportPayload(row);
    const createdProfile = await profileService.saveProfile(JSON.parse(JSON.stringify(payload)));
    if (row.data.cookiesRaw) {
        try {
            await profileService.importCookies(
                createdProfile.id,
                row.data.cookiesRaw,
                row.data.startupUrls[0] || '',
                true
            );
        } catch (cookieError) {
            await profileService.deleteProfile(createdProfile.id, { permanent: true }).catch(() => {});
            throw new Error(`${translate('batchImportCookieFailed')}: ${cookieError?.message || cookieError}`);
        }
    }
    return createdProfile;
}

async function handleImport() {
    if (isImporting.value) return;
    showNotice('', '');
    const validRows = parsed.value.rows.filter((row) => row.status === 'valid');
    if (!validRows.length) {
        showNotice('error', translate('batchImportNoValidRows'));
        return;
    }
    if (!assertQuotaAllows(validRows.length)) return;

    isImporting.value = true;
    resultRows.value = [];
    importResult.value = { ok: 0, failed: 0 };
    const results = [];
    let succeededCount = 0;
    let failedCount = 0;

    try {
        for (const row of validRows) {
            try {
                await importSingleRow(row);
                succeededCount += 1;
                results.push({
                    ok: true,
                    line: row.lineNumber,
                    name: row.data.name,
                    text: translateWithParams('batchImportResultItemOk', {
                        line: row.lineNumber,
                        name: row.data.name
                    })
                });
            } catch (error) {
                failedCount += 1;
                results.push({
                    ok: false,
                    line: row.lineNumber,
                    name: row.data.name,
                    text: translateWithParams('batchImportResultItemFailed', {
                        line: row.lineNumber,
                        name: row.data.name,
                        reason: error?.message || translate('batchImportSaveFailed')
                    })
                });
            }
        }
        await profileStore.loadProfiles().catch(() => {});
        resultRows.value = results;
        importResult.value = { ok: succeededCount, failed: failedCount };
        if (succeededCount > 0) {
            emit('imported', { ok: succeededCount, failed: failedCount, results });
        }
        showNotice(
            failedCount > 0 ? 'error' : 'success',
            translateWithParams('batchImportResultSummary', { ok: succeededCount, failed: failedCount })
        );
    } finally {
        isImporting.value = false;
    }
}
</script>

<style scoped>
.batch-import-modal {
    width: 820px;
    max-width: calc(100vw - 40px);
}

.batch-import-close {
    width: 26px;
    height: 26px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 14px;
}

.batch-import-body {
    max-height: 72vh;
    overflow-y: auto;
}

.batch-import-subtitle {
    margin: 0 0 12px;
    font-size: 11px;
    line-height: 1.5;
    color: var(--text-secondary);
}

.batch-import-toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
}

.batch-import-toolbar button {
    font-size: 11px;
}

.hidden-file-input {
    display: none;
}

.form-field {
    margin-bottom: 8px;
}

.field-label {
    display: block;
    margin-bottom: 5px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-secondary);
}

.batch-import-textarea {
    width: 100%;
    min-height: 140px;
    resize: vertical;
    font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
    font-size: 11px;
    line-height: 1.5;
}

.field-hint {
    margin: 4px 0 0;
    font-size: 10px;
    line-height: 1.5;
    color: var(--text-muted);
}

.batch-import-summary-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 20px;
    margin-bottom: 6px;
}

.batch-import-summary {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-secondary);
}

.form-notice {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 10px;
    padding: 9px 12px;
    border-radius: var(--radius-control);
    font-size: 11px;
    line-height: 1.5;
    word-break: break-word;
}

.form-notice.error {
    color: #B42318;
    background: var(--danger-soft);
    border: 1px solid #FBC9C2;
}

.form-notice.success {
    color: #00701F;
    background: var(--success-soft);
    border: 1px solid #B7EBC1;
}

.notice-action {
    flex-shrink: 0;
    height: 24px;
    padding: 0 10px;
    font-size: 11px;
}

.batch-import-preview-wrap {
    margin-top: 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
    padding: 10px;
    background: var(--card-bg);
}

.batch-import-preview-title {
    margin-bottom: 8px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-primary);
}

.batch-import-empty {
    margin: 0;
    font-size: 10.5px;
    color: var(--text-muted);
}

.batch-import-table-scroll {
    max-height: 260px;
    overflow: auto;
}

.batch-import-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 10.5px;
}

.batch-import-table th,
.batch-import-table td {
    padding: 6px 8px;
    border-bottom: 1px solid var(--border);
    text-align: left;
    vertical-align: top;
    word-break: break-word;
}

.batch-import-table th {
    position: sticky;
    top: 0;
    background: var(--surface-hover);
    color: var(--text-secondary);
    font-weight: 600;
    white-space: nowrap;
}

.batch-status-chip {
    display: inline-block;
    padding: 2px 6px;
    border-radius: 9px;
    font-size: 10px;
    font-weight: 600;
    white-space: nowrap;
}

.batch-status-chip.valid {
    color: #00701F;
    background: var(--success-soft);
}

.batch-status-chip.error {
    color: #B42318;
    background: var(--danger-soft);
}

.batch-import-reason {
    max-width: 220px;
    color: var(--text-secondary);
}

.batch-import-result {
    margin-top: 10px;
    padding: 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
    background: var(--surface-hover);
}

.batch-import-result-line {
    font-size: 10.5px;
    line-height: 1.6;
    word-break: break-word;
}

.batch-import-result-line.ok {
    color: #00701F;
}

.batch-import-result-line.failed {
    color: #B42318;
}
</style>
