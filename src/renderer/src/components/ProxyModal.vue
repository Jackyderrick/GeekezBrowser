<template>
    <div id="proxyModal" class="modal-overlay proxy-manager-overlay" :class="{ active: uiStore.proxyModalVisible }">
        <div class="modal-content proxy-manager-modal ui-modal-shell">
            <div class="modal-header">
                <span data-i18n="manageChain">{{ $t('manageChain') }}</span>
                <button type="button" class="ui-modal-close" :aria-label="$t('btnClose')" @click="uiStore.closeProxyManager()">✕</button>
            </div>

            <div class="proxy-settings-bar">
                <div class="proxy-settings-primary">
                    <label class="pre-proxy-toggle">
                        <span class="switch-track" :class="{ on: proxyStore.settings.enablePreProxy }">
                            <input type="checkbox" v-model="proxyStore.settings.enablePreProxy" @change="handlePreProxyToggle">
                            <span class="switch-thumb"></span>
                        </span>
                        <span>{{ $t('enablePreProxy') }}</span>
                    </label>
                    <span class="pre-proxy-status" :class="{ 'is-enabled': proxyStore.settings.enablePreProxy }">{{ proxyStore.proxyStatusText }}</span>
                </div>
                <div class="proxy-settings-secondary">
                    <select v-model="proxyStore.settings.mode" class="proxy-mode-select" @change="proxyStore.saveSettings">
                        <option v-for="m in proxyStore.modes" :key="m.value" :value="m.value">{{ $t(m.labelKey || m.label) }}</option>
                    </select>
                    <label class="proxy-notify-toggle">
                        <input type="checkbox" v-model="proxyStore.settings.notify" class="proxy-notify-check" @change="proxyStore.saveSettings">
                        <span data-i18n="notify">{{ $t('notify') }}</span>
                    </label>
                </div>
            </div>

            <div class="tab-header proxy-group-tabs">
                <div class="tab-btn no-drag" :class="{ active: proxyStore.currentGroup === 'manual' }" @click="proxyStore.switchGroup('manual')">
                    {{ $t('groupManual') }}
                </div>
                <div v-for="sub in proxyStore.subscriptions" :key="sub.id"
                    class="tab-btn no-drag" :class="{ active: proxyStore.currentGroup === sub.id }"
                    @click="proxyStore.switchGroup(sub.id)">
                    {{ sub.name || $t('proxyModalUxSubFallback') }}
                </div>
            </div>

            <div class="proxy-group-toolbar">
                <div class="proxy-group-title">
                    {{ currentGroupName }} ({{ proxyStore.currentGroupNodes.length }})
                </div>
                <div class="proxy-group-actions">
                    <button class="outline proxy-toolbar-btn" @click="handleTestGroup">
                        ⚡ {{ $t('btnTestGroup') }}
                    </button>
                    <button v-if="proxyStore.currentGroup !== 'manual'" class="outline proxy-toolbar-btn" @click="handleEditSub">
                        {{ $t('btnEditSub') }}
                    </button>
                    <button class="outline proxy-toolbar-btn" @click="handleNewSub">
                        {{ $t('btnImportSub') }}
                    </button>
                    <button class="outline proxy-toolbar-btn" @click="openBatchModal">
                        + {{ $t('batchAdd') }}
                    </button>
                </div>
            </div>

            <div v-if="proxyStore.lastAutoSwitchNotice" class="proxy-auto-switch-notice" role="status">
                <span class="proxy-auto-switch-text">{{ proxyStore.lastAutoSwitchNotice }}</span>
                <button type="button" class="ui-modal-close proxy-notice-close" :aria-label="$t('proxyModalUxDismissNotice')" @click="dismissAutoSwitchNotice">✕</button>
            </div>

            <form class="proxy-add-form" @submit.prevent="handleAddSingleNode">
                <div class="proxy-add-form-title">{{ $t('proxyModalUxAddNodeTitle') }}</div>
                <div class="proxy-add-form-row">
                    <input v-model="newNodeUrl" type="text" class="proxy-add-input" :placeholder="$t('proxyModalUxLinkPlaceholder')" spellcheck="false" autocomplete="off">
                    <input v-model="newNodeRemark" type="text" class="proxy-add-remark" maxlength="120" :placeholder="$t('proxyModalUxRemarkPlaceholder')">
                    <label class="proxy-add-check">
                        <input type="checkbox" v-model="testAfterAdd">
                        <span>{{ $t('proxyModalUxTestAfterAdd') }}</span>
                    </label>
                    <button class="primary proxy-add-submit" type="submit" :disabled="!newNodeUrl.trim() || addingNode">
                        {{ addingNode ? $t('proxyModalUxAdding') : $t('proxyModalUxAddButton') }}
                    </button>
                </div>
                <div v-if="addFeedback.text" class="proxy-add-feedback" :class="addFeedback.tone" role="status">{{ addFeedback.text }}</div>
            </form>

            <div class="proxy-list-container">
                <div v-for="p in proxyStore.currentGroupNodes" :key="p.id"
                    class="proxy-row proxy-node-row no-drag"
                    :class="{ 'proxy-node-selected': isNodeSelected(p.id) }">
                    <div class="proxy-left">
                        <input :type="proxyStore.settings.mode === 'single' ? 'radio' : 'checkbox'"
                            :name="'ps_' + p.id"
                            :checked="isNodeActive(p)"
                            @change="handleNodeToggle(p.id)"
                            class="proxy-node-check no-drag">
                    </div>
                    <div class="proxy-mid proxy-node-mid">
                        <div class="proxy-header proxy-node-header">
                            <span class="proxy-proto">{{ getNodeProto(p.url) }}</span>
                            <span class="proxy-remark" :title="displayNodeName(p)">{{ displayNodeName(p) }}</span>
                            <span class="proxy-latency" :class="getLatencyTone(p)">{{ getLatencyText(p) }}</span>
                            <span v-if="isFailedNode(p) && !proxyStore.testingIds.has(p.id)" class="proxy-node-failure">
                                <span class="proxy-node-failure-text" :title="getSanitizedFailureText(p)">{{ getFailureSummary(p) }}</span>
                                <button type="button" class="outline proxy-copy-failure-btn" @click="copyFailureReason(p)">
                                    {{ copiedFailureId === p.id ? $t('proxyModalUxCopied') : $t('proxyModalUxCopyFailure') }}
                                </button>
                            </span>
                        </div>
                    </div>
                    <div class="proxy-right proxy-node-actions">
                        <button class="outline no-drag" @click="proxyStore.testLatency(p.id)" :disabled="proxyStore.testingIds.has(p.id)">
                            {{ proxyStore.testingIds.has(p.id) ? $t('proxyModalUxTesting') : $t('btnTest') }}
                        </button>
                        <button v-if="proxyStore.currentGroup === 'manual'" class="outline no-drag" @click="handleEditNode(p)">
                            {{ $t('btnEdit') }}
                        </button>
                        <button class="danger no-drag" :aria-label="$t('delete')" @click="proxyStore.deleteProxy(p.id)">✕</button>
                    </div>
                </div>
                <div v-if="proxyStore.currentGroupNodes.length === 0" class="proxy-empty-state">
                    <div class="proxy-empty-title">{{ $t('proxyModalUxEmptyTitle') }}</div>
                    <div class="proxy-empty-guide">{{ $t('proxyModalUxEmptyGuide') }}</div>
                </div>
            </div>

            <div class="modal-footer proxy-manager-footer">
                <button class="primary proxy-done-btn" @click="uiStore.closeProxyManager()">{{ $t('done') }}</button>
            </div>
        </div>
    </div>

    <div v-if="uiStore.batchAddProxyModalVisible" class="modal-overlay active proxy-sub-overlay">
        <div class="modal-content proxy-sub-modal ui-modal-shell">
            <div class="modal-header">
                <span>{{ $t('batchAdd') }}</span>
                <button type="button" class="ui-modal-close" :aria-label="$t('btnClose')" @click="closeBatchModal">✕</button>
            </div>
            <p class="proxy-batch-hint">{{ $t('proxyModalUxBatchHint') }}</p>
            <textarea v-model="batchInput" class="proxy-batch-textarea" :placeholder="$t('proxyModalUxBatchPlaceholder')" spellcheck="false"></textarea>
            <div v-if="batchReport.summary || batchReport.warning || batchReport.invalidLines.length > 0" class="proxy-batch-report">
                <div v-if="batchReport.summary" class="proxy-batch-summary" :class="batchReport.added > 0 ? 'is-success' : 'is-danger'">{{ batchReport.summary }}</div>
                <div v-if="batchReport.warning" class="proxy-batch-warning">{{ batchReport.warning }}</div>
                <div v-if="batchReport.invalidLines.length > 0" class="proxy-batch-invalid-list">
                    <div class="proxy-batch-invalid-title">{{ $t('proxyModalUxBatchInvalidTitle') }}</div>
                    <div v-for="item in batchReport.invalidLines" :key="item.lineNumber" class="proxy-batch-invalid-item">
                        {{ formatBatchInvalidItem(item) }}
                    </div>
                </div>
            </div>
            <div class="modal-footer proxy-sub-footer">
                <button type="button" class="outline" @click="closeBatchModal">{{ $t('cancel') }}</button>
                <button type="button" class="primary" @click="handleSubmitBatch" :disabled="!batchInput.trim()">{{ $t('proxyModalUxBatchSubmit') }}</button>
            </div>
        </div>
    </div>

    <div v-if="editNodeModalVisible" class="modal-overlay active proxy-sub-overlay" @mousedown.self="closeEditNodeModal">
        <div class="modal-content proxy-sub-modal proxy-edit-modal ui-modal-shell">
            <div class="modal-header">
                <span>{{ $t('proxyModalUxEditTitle') }}</span>
                <button type="button" class="ui-modal-close" :aria-label="$t('btnClose')" @click="closeEditNodeModal">✕</button>
            </div>
            <div class="proxy-edit-form">
                <label class="proxy-edit-label">{{ $t('remark') }}</label>
                <input v-model="editNodeForm.remark" type="text" maxlength="120">

                <label class="proxy-edit-label">{{ $t('proxyLink') }}</label>
                <textarea
                    v-model="editNodeForm.url"
                    rows="5"
                    spellcheck="false"
                    autocomplete="off"
                    :placeholder="$t('proxyModalUxEditLinkPlaceholder')"
                ></textarea>
            </div>
            <div class="modal-footer proxy-sub-footer">
                <button class="outline" @click="closeEditNodeModal">{{ $t('cancel') }}</button>
                <button class="primary" @click="handleSubmitEditNode">{{ $t('save') }}</button>
            </div>
        </div>
    </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProxyStore } from '../store/useProxyStore';
import { getProxyRemark, getUnsupportedXrayInsecureWarning, uuidv4 } from '../utils/helpers';
import { analyzeProxyLines, getProxyInvalidReasonText } from '../services/proxy.service';
import { sanitizeDiagnosticText } from '../utils/batchLaunch';

const uiStore = useUIStore();
const proxyStore = useProxyStore();

const batchInput = ref('');
const batchReport = ref({
    summary: '',
    added: 0,
    warning: '',
    invalidLines: []
});
const newNodeUrl = ref('');
const newNodeRemark = ref('');
const testAfterAdd = ref(true);
const addingNode = ref(false);
const addFeedback = ref({
    tone: '',
    text: ''
});
const copiedFailureId = ref('');
const editNodeModalVisible = ref(false);
const editNodeForm = ref({
    id: '',
    remark: '',
    url: ''
});
let copiedFailureTimer = null;

const translate = (key) => (typeof window !== 'undefined' && window.t ? window.t(key) : key);

const translateWithParams = (key, params) => {
    let text = translate(key);
    Object.entries(params || {}).forEach(([name, value]) => {
        text = text.split(`{${name}}`).join(String(value));
    });
    return text;
};

const currentGroupName = computed(() => {
    if (proxyStore.currentGroup === 'manual') return translate('proxyModalUxManualFallback');
    const sub = proxyStore.subscriptions.find(s => s.id === proxyStore.currentGroup);
    return sub ? sub.name : translate('proxyModalUxSubFallback');
});

const isNodeSelected = (id) => {
    return proxyStore.settings.mode === 'single' && proxyStore.settings.selectedId === id;
};

const isNodeActive = (node) => {
    if (proxyStore.settings.mode === 'single') return isNodeSelected(node.id);
    return node.enable !== false;
};

const handleNodeToggle = (id) => {
    if (proxyStore.settings.mode === 'single') {
        proxyStore.selectProxy(id);
    } else {
        proxyStore.toggleProxy(id);
    }
};

const getNodeProto = (url) => {
    return (String(url || '').split('://')[0] || 'DIRECT').toUpperCase();
};

const displayNodeName = (node) => {
    const remark = String(node?.remark || '').trim();
    if (remark) return remark;
    return getProxyRemark(node?.url) || translate('proxyModalUxNodeFallback');
};

const isFailedNode = (node) => {
    return node?.latency === -1 || node?.latency === 9999;
};

const getLatencyTone = (node) => {
    if (proxyStore.testingIds.has(node.id)) return 'latency-testing';
    if (node.latency === undefined) return 'latency-idle';
    if (isFailedNode(node)) return 'latency-danger';
    if (node.latency < 500) return 'latency-success';
    if (node.latency < 1000) return 'latency-warning';
    return 'latency-danger';
};

const getLatencyText = (node) => {
    if (proxyStore.testingIds.has(node.id)) return translate('proxyModalUxTesting');
    if (node.latency === undefined) return '-';
    if (isFailedNode(node)) return translate('proxyModalUxFailed');
    return node.latency + 'ms';
};

const getSanitizedFailureText = (node) => {
    const sanitized = sanitizeDiagnosticText(String(node?.latencyErr || ''));
    if (!sanitized || /^(fail|error)$/i.test(sanitized)) return translate('proxyModalUxUnknownFailure');
    return sanitized;
};

const getFailureSummary = (node) => {
    const text = getSanitizedFailureText(node);
    return text.length > 96 ? text.slice(0, 93) + '...' : text;
};

const copyFailureReason = async (node) => {
    const text = getSanitizedFailureText(node);
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
        } else {
            const helper = document.createElement('textarea');
            helper.value = text;
            helper.setAttribute('readonly', '');
            document.body.appendChild(helper);
            helper.select();
            document.execCommand('copy');
            document.body.removeChild(helper);
        }
        copiedFailureId.value = node.id;
        if (copiedFailureTimer) clearTimeout(copiedFailureTimer);
        copiedFailureTimer = setTimeout(() => {
            copiedFailureId.value = '';
            copiedFailureTimer = null;
        }, 1800);
    } catch (error) {
        uiStore.showAlert(translate('proxyModalUxCopyFailed'));
    }
};

const setAddFeedback = (tone, text) => {
    addFeedback.value = { tone, text };
};

const handleAddSingleNode = async () => {
    const rawInput = String(newNodeUrl.value || '').trim();
    if (!rawInput) return;
    const nonEmptyLines = rawInput.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (nonEmptyLines.length !== 1) {
        setAddFeedback('is-danger', translate('proxyModalUxSingleLineOnly'));
        return;
    }
    const analysis = analyzeProxyLines(nonEmptyLines[0]);
    if (analysis.invalidLines.length > 0 || analysis.validLines.length !== 1) {
        const reasonKey = analysis.invalidLines[0]?.reason || 'invalidFormat';
        const reasonText = getProxyInvalidReasonText(reasonKey);
        setAddFeedback('is-danger', translateWithParams('proxyUxBatchInvalidLine', { line: 1, reason: reasonText }));
        return;
    }
    addingNode.value = true;
    try {
        const line = analysis.validLines[0].text;
        const remark = String(newNodeRemark.value || '').trim() || getProxyRemark(line) || translate('proxyModalUxNodeFallback');
        const node = {
            id: uuidv4(),
            remark,
            url: line,
            enable: true,
            groupId: proxyStore.currentGroup
        };
        proxyStore.settings.preProxies = [...(proxyStore.settings.preProxies || []), node];
        await proxyStore.saveSettings();
        newNodeUrl.value = '';
        newNodeRemark.value = '';
        if (testAfterAdd.value) {
            await proxyStore.testLatency(node.id);
        }
        setAddFeedback('is-success', translateWithParams('proxyModalUxAddSuccess', { remark: node.remark }));
    } catch (error) {
        const reason = error?.message || String(error || '');
        setAddFeedback('is-danger', translateWithParams('proxyModalUxAddFailed', { reason }));
    } finally {
        addingNode.value = false;
    }
};

const dismissAutoSwitchNotice = () => {
    proxyStore.lastAutoSwitchNotice = '';
};

const openBatchModal = () => {
    batchReport.value = { summary: '', added: 0, warning: '', invalidLines: [] };
    uiStore.batchAddProxyModalVisible = true;
};

const closeBatchModal = () => {
    uiStore.batchAddProxyModalVisible = false;
    batchReport.value = { summary: '', added: 0, warning: '', invalidLines: [] };
};

const maskProxyLinePreview = (rawLine) => {
    let text = String(rawLine || '').replace(/\s+/g, ' ').trim();
    if (!text) return translate('proxyModalUxUnknownFailure');
    text = text
        .replace(/([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)[^/@\s]+@/g, '$1***@')
        .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '***')
        .replace(/([?&](?:password|passwd|pass|secret|token|auth|key|uuid|sid|pbk)=)[^&\s]+/gi, '$1***')
        .replace(/((?:password|passwd|pass|secret|token|auth|key|uuid|sid|pbk)\s*[:=]\s*)([^\s,;&]+)/gi, '$1***');
    return text.length > 48 ? text.slice(0, 45) + '...' : text;
};

const formatBatchInvalidItem = (item) => {
    return translateWithParams('proxyModalUxBatchInvalidItem', {
        line: item.lineNumber,
        reason: item.reason,
        preview: item.preview
    });
};

const handleTestGroup = async () => {
    await proxyStore.testCurrentGroup();
};

const handlePreProxyToggle = async () => {
    const enabled = !!proxyStore.settings.enablePreProxy;
    try {
        await proxyStore.saveSettings();
        uiStore.showAlert(enabled ? translate('preProxyEnabledMsg') : translate('preProxyDisabledMsg'));
    } catch (error) {
        proxyStore.settings.enablePreProxy = !enabled;
        uiStore.showAlert(translate('preProxySaveFailed') + (error?.message || error));
    }
};

const handleEditSub = () => {
    const sub = proxyStore.subscriptions.find(s => s.id === proxyStore.currentGroup);
    if (!sub) return;
    uiStore.currentSubEdit = sub;
    uiStore.subEditModalVisible = true;
};

const handleNewSub = () => {
    uiStore.currentSubEdit = null;
    uiStore.subEditModalVisible = true;
};

const handleEditNode = (node) => {
    if (!node) return;
    editNodeForm.value = {
        id: node.id,
        remark: node.remark || '',
        url: node.url || ''
    };
    editNodeModalVisible.value = true;
};

const closeEditNodeModal = () => {
    editNodeModalVisible.value = false;
};

const handleSubmitEditNode = async () => {
    const targetId = editNodeForm.value.id;
    const target = proxyStore.settings.preProxies.find(p => p.id === targetId);
    if (!target) {
        closeEditNodeModal();
        return;
    }

    const url = String(editNodeForm.value.url || '').trim();
    if (!url) {
        uiStore.showAlert(translate('proxyModalUxUrlRequired'));
        return;
    }

    const remark = String(editNodeForm.value.remark || '').trim();
    const insecureWarning = getUnsupportedXrayInsecureWarning([url]);
    target.url = url;
    target.remark = remark || getProxyRemark(url) || target.remark || translate('proxyModalUxNodeFallback');
    await proxyStore.saveSettings();
    closeEditNodeModal();
    if (insecureWarning) {
        uiStore.showAlert(insecureWarning);
    }
};

const handleSubmitBatch = async () => {
    if (!batchInput.value.trim()) return;
    const rawInput = batchInput.value;
    const insecureWarning = getUnsupportedXrayInsecureWarning(rawInput);
    const count = await proxyStore.batchAddProxy(rawInput, proxyStore.currentGroup);
    const report = proxyStore.batchValidationReport || { invalidLines: [] };
    const invalidLines = (Array.isArray(report.invalidLines) ? report.invalidLines : []).map(item => ({
        lineNumber: item.lineNumber,
        reason: getProxyInvalidReasonText(item.reason),
        rawText: item.text,
        preview: maskProxyLinePreview(item.text)
    }));
    const summary = translateWithParams('proxyModalUxBatchResult', {
        added: count,
        invalid: invalidLines.length
    });
    batchReport.value = {
        summary,
        added: count,
        warning: insecureWarning,
        invalidLines
    };
    if (count > 0) {
        await proxyStore.loadSettings();
        if (invalidLines.length === 0) {
            const message = insecureWarning ? `${summary}\n\n${insecureWarning}` : summary;
            uiStore.showAlert(message);
            batchInput.value = '';
            batchReport.value = { summary: '', added: 0, warning: '', invalidLines: [] };
            uiStore.batchAddProxyModalVisible = false;
        } else {
            batchInput.value = invalidLines.map(item => item.rawText || '').join('\n');
        }
    } else if (invalidLines.length === 0) {
        uiStore.showAlert(translate('batchAddFail'));
    }
};

onMounted(() => {
    proxyStore.loadSettings();
});

onUnmounted(() => {
    if (copiedFailureTimer) clearTimeout(copiedFailureTimer);
});
</script>

<style scoped>
.proxy-manager-modal {
    min-height: 520px;
}

.proxy-settings-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
    margin-bottom: 12px;
    padding: 10px 12px;
    flex-shrink: 0;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
}

.proxy-settings-primary,
.proxy-settings-secondary {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
}

.proxy-mode-select {
    width: 160px;
    margin: 0;
}

.proxy-notify-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    margin: 0;
    font-size: 12px;
    cursor: pointer;
    white-space: nowrap;
}

.proxy-notify-check {
    width: auto;
    margin: 0;
}

.pre-proxy-toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    font-size: 12px;
    cursor: pointer;
    white-space: nowrap;
}

.switch-track {
    position: relative;
    width: 32px;
    height: 18px;
    background: var(--border-strong);
    border-radius: 9px;
    transition: background-color 0.18s ease;
}

.switch-track.on {
    background: var(--accent);
}

.switch-track input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
}

.switch-thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 14px;
    height: 14px;
    background: var(--card-bg);
    border-radius: 50%;
    box-shadow: var(--shadow-card);
    transition: transform 0.18s ease;
    pointer-events: none;
}

.switch-track.on .switch-thumb {
    transform: translateX(14px);
}

.pre-proxy-status {
    padding: 2px 8px;
    font-size: 11px;
    color: var(--text-secondary);
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: 4px;
    white-space: nowrap;
}

.pre-proxy-status.is-enabled {
    color: var(--accent);
    background: var(--accent-soft);
    border-color: var(--accent-border);
}

.proxy-group-tabs {
    flex-shrink: 0;
    flex-wrap: nowrap;
    gap: 2px;
}

.proxy-group-toolbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 10px;
    padding: 8px 12px;
    flex-shrink: 0;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
}

.proxy-group-title {
    font-size: 13px;
    font-weight: 700;
    color: var(--accent);
}

.proxy-group-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
}

.proxy-toolbar-btn {
    min-height: 28px;
    padding: 0 10px;
    font-size: 11px;
    white-space: nowrap;
}

.proxy-auto-switch-notice {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 10px;
    padding: 8px 10px;
    flex-shrink: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--warning);
    background: var(--warning-soft);
    border: 1px solid var(--warning-soft);
    border-radius: var(--radius-control);
}

.proxy-auto-switch-text {
    min-width: 0;
    overflow-wrap: anywhere;
}

.proxy-notice-close {
    flex-shrink: 0;
}

.proxy-add-form {
    margin-bottom: 10px;
    padding: 10px 12px;
    flex-shrink: 0;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
}

.proxy-add-form-title {
    margin-bottom: 8px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-primary);
}

.proxy-add-form-row {
    display: grid;
    grid-template-columns: minmax(0, 1.6fr) minmax(0, 0.8fr) auto auto;
    gap: 8px;
    align-items: center;
}

.proxy-add-input,
.proxy-add-remark {
    width: 100%;
    min-width: 0;
    margin: 0;
    font-size: 12px;
}

.proxy-add-check {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-size: 12px;
    color: var(--text-secondary);
    white-space: nowrap;
    cursor: pointer;
}

.proxy-add-check input {
    width: auto;
    margin: 0;
}

.proxy-add-submit {
    min-width: 88px;
    white-space: nowrap;
}

.proxy-add-feedback {
    margin-top: 8px;
    font-size: 12px;
    line-height: 1.5;
    overflow-wrap: anywhere;
}

.proxy-add-feedback.is-success {
    color: var(--success);
}

.proxy-add-feedback.is-danger {
    color: var(--danger);
}

.proxy-list-container {
    flex: 1;
    min-height: 120px;
    margin: 0;
    padding: 4px;
    overflow-y: auto;
    background: var(--input-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
}

.proxy-row.proxy-node-row {
    display: flex;
    align-items: center;
    gap: 8px;
    height: auto;
    min-height: 46px;
    padding: 8px 10px;
    border-radius: 6px;
}

.proxy-node-selected {
    background: var(--accent-soft);
}

.proxy-node-check {
    width: auto;
    margin: 0;
    cursor: pointer;
}

.proxy-node-mid {
    min-width: 0;
}

.proxy-node-header {
    flex-wrap: wrap;
    gap: 6px 8px;
    min-width: 0;
}

.proxy-node-header .proxy-proto {
    margin-right: 0;
}

.proxy-node-header .proxy-remark {
    flex: 1 1 120px;
    min-width: 0;
    margin-right: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.proxy-latency {
    margin-left: 0;
    border-color: var(--border);
    color: var(--text-secondary);
    background: var(--canvas);
    white-space: nowrap;
}

.proxy-latency.latency-idle {
    color: var(--text-secondary);
    background: var(--canvas);
    border-color: var(--border);
}

.proxy-latency.latency-testing {
    color: var(--accent);
    background: var(--accent-soft);
    border-color: var(--accent-border);
}

.proxy-latency.latency-success {
    color: var(--success);
    background: var(--success-soft);
    border-color: var(--success-soft);
}

.proxy-latency.latency-warning {
    color: var(--warning);
    background: var(--warning-soft);
    border-color: var(--warning-soft);
}

.proxy-latency.latency-danger {
    color: var(--danger);
    background: var(--danger-soft);
    border-color: var(--danger-soft);
}

.proxy-node-failure {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    max-width: 100%;
    color: var(--danger);
    font-size: 11px;
    line-height: 1.4;
}

.proxy-node-failure-text {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.proxy-copy-failure-btn {
    flex-shrink: 0;
    height: 22px;
    min-height: 22px;
    min-width: 0;
    padding: 0 7px;
    font-size: 10px;
    line-height: 1;
    white-space: nowrap;
}

.proxy-node-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
}

.proxy-empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 140px;
    padding: 28px 20px;
    text-align: center;
}

.proxy-empty-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-primary);
}

.proxy-empty-guide {
    max-width: 440px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--text-secondary);
}

.proxy-manager-footer,
.proxy-sub-footer {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 10px;
}

.proxy-done-btn {
    min-width: 120px;
    font-weight: 600;
}

.proxy-sub-overlay {
    z-index: 1300;
}

.proxy-sub-modal {
    width: min(520px, calc(100vw - 32px));
    max-height: calc(100vh - var(--titlebar-height) - 32px);
}

.proxy-edit-modal {
    width: min(540px, calc(100vw - 32px));
}

.proxy-batch-hint {
    margin: 0 0 10px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--text-secondary);
}

.proxy-batch-textarea {
    width: 100%;
    height: 230px;
    margin: 0;
    box-sizing: border-box;
    font-family: var(--font-mono);
    font-size: 11px;
    resize: vertical;
}

.proxy-batch-report {
    max-height: 150px;
    margin-top: 10px;
    padding: 10px 12px;
    overflow-y: auto;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
}

.proxy-batch-summary {
    font-size: 12px;
    font-weight: 600;
    line-height: 1.5;
}

.proxy-batch-summary.is-success {
    color: var(--success);
}

.proxy-batch-summary.is-danger {
    color: var(--danger);
}

.proxy-batch-warning {
    margin-top: 6px;
    font-size: 11px;
    line-height: 1.5;
    color: var(--warning);
}

.proxy-batch-invalid-list {
    margin-top: 8px;
}

.proxy-batch-invalid-title {
    margin-bottom: 4px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-primary);
}

.proxy-batch-invalid-item {
    padding: 3px 0;
    font-family: var(--font-mono);
    font-size: 11px;
    line-height: 1.5;
    color: var(--danger);
    overflow-wrap: anywhere;
}

.proxy-edit-form {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.proxy-edit-form input,
.proxy-edit-form textarea {
    margin: 0;
}

.proxy-edit-label {
    margin: 0;
    font-size: 12px;
    color: var(--text-secondary);
}

@media (max-width: 760px) {
    .proxy-add-form-row {
        grid-template-columns: 1fr;
    }

    .proxy-settings-bar {
        align-items: stretch;
    }

    .proxy-settings-primary,
    .proxy-settings-secondary {
        justify-content: space-between;
    }
}
</style>
