import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { ipcService } from '../services/ipc.service';
import { analyzeProxyLines, proxyService } from '../services/proxy.service';
import { getProxyRemark, uuidv4 } from '../utils/helpers';
import { useUIStore } from './useUIStore';

const PROXY_PERSIST_DEBOUNCE_MS = 200;

const formatAutoSwitchNotice = (node) => {
    const remark = String(node?.remark || node?.url || '');
    const latency = Number(node?.latency) || 0;
    if (typeof window !== 'undefined' && window.t) {
        const template = window.t('proxyUxAutoSwitched');
        if (template && template !== 'proxyUxAutoSwitched') {
            return String(template)
                .split('{remark}').join(remark)
                .split('{latency}').join(String(latency));
        }
    }
    return `Auto-switched to the fastest node: ${remark} (${latency} ms)`;
};

export const useProxyStore = defineStore('proxy', () => {
    const settings = ref({
        preProxies: [],
        subscriptions: [],
        mode: 'single',
        notify: false,
        selectedId: null,
        enablePreProxy: false
    });
    const currentGroup = ref('manual');
    const testingIds = ref(new Set());
    const lastAutoSwitchNotice = ref('');
    const batchValidationReport = ref({ total: 0, validLines: [], invalidLines: [] });
    let persistTimer = null;
    let saveQueue = Promise.resolve();

    const modes = [
        { value: 'single', label: 'Single Node', labelKey: 'modeSingle' },
        { value: 'balance', label: 'Load Balance', labelKey: 'modeBalance' },
        { value: 'failover', label: 'Failover', labelKey: 'modeFailover' }
    ];

    const currentGroupNodes = computed(() => {
        const nodes = settings.value.preProxies || [];
        if (currentGroup.value === 'manual') {
            return nodes.filter(p => !p.groupId || p.groupId === 'manual');
        }
        return nodes.filter(p => p.groupId === currentGroup.value);
    });

    const manualNodes = computed(() => (settings.value.preProxies || []).filter(p => !p.groupId || p.groupId === 'manual'));
    const subscriptions = computed(() => settings.value.subscriptions || []);

    const proxyStatusText = computed(() => {
        if (!settings.value.enablePreProxy) return 'OFF';
        const count = settings.value.mode === 'single'
            ? (settings.value.selectedId ? 1 : 0)
            : (settings.value.preProxies || []).filter(p => p.enable !== false).length;
        let modeText = '';
        if (settings.value.mode === 'single') modeText = window.t ? window.t('modeSingle') : 'Single';
        else if (settings.value.mode === 'balance') modeText = window.t ? window.t('modeBalance') : 'Balance';
        else modeText = window.t ? window.t('modeFailover') : 'Failover';
        return `${modeText} [${count}]`;
    });

    const proxyStatusStyle = computed(() => {
        if (!settings.value.enablePreProxy) return { color: 'var(--text-secondary)', border: '1px solid var(--border)' };
        return { color: 'var(--accent)', border: '1px solid var(--accent)' };
    });

    const setTesting = (id, active) => {
        const next = new Set(testingIds.value);
        if (active) next.add(id);
        else next.delete(id);
        testingIds.value = next;
    };

    const performSaveSettings = async () => {
        const fields = ['preProxies', 'subscriptions', 'mode', 'notify', 'selectedId', 'enablePreProxy'];
        const payload = JSON.parse(JSON.stringify(Object.fromEntries(fields.map(key => [key, settings.value[key]]))));
        await ipcService.saveSettings(payload);
    };

    const saveSettings = () => {
        const queuedSave = saveQueue.then(() => performSaveSettings());
        saveQueue = queuedSave.catch(() => { });
        return queuedSave;
    };

    const schedulePersistSettings = (delay = PROXY_PERSIST_DEBOUNCE_MS) => {
        if (persistTimer) clearTimeout(persistTimer);
        persistTimer = setTimeout(() => {
            persistTimer = null;
            saveSettings().catch((error) => {
                console.error('[ProxyStore] Failed to persist proxy latency:', error);
            });
        }, delay);
    };

    const flushPendingSave = async () => {
        if (persistTimer) {
            clearTimeout(persistTimer);
            persistTimer = null;
        }
        return saveSettings();
    };

    const loadSettings = async () => {
        try {
            const data = await ipcService.getSettings();
            if (data) settings.value = { ...settings.value, ...data };
        } catch (e) {
            console.error('[ProxyStore] Failed to load settings:', e);
        }
    };

    const switchGroup = (groupId) => {
        currentGroup.value = groupId;
    };

    const writeLatencyResult = (id, res) => {
        const target = settings.value.preProxies.find(x => x.id === id);
        if (!target) return;
        const success = res?.success !== false && Number(res?.latency) >= 0;
        target.latency = success ? Number(res.latency) : -1;
        target.latencyErr = success ? '' : (res?.error || res?.msg || 'Fail');
    };

    const testLatency = async (id) => {
        const proxy = settings.value.preProxies.find(x => x.id === id);
        if (!proxy) return null;
        setTesting(id, true);
        try {
            const res = await proxyService.testLatency(proxy.url);
            writeLatencyResult(id, res);
            schedulePersistSettings();
            return res;
        } catch (error) {
            const failure = { success: false, latency: -1, error: error?.message || 'Error' };
            writeLatencyResult(id, failure);
            schedulePersistSettings();
            return failure;
        } finally {
            setTesting(id, false);
        }
    };

    const testCurrentGroup = async () => {
        const list = currentGroupNodes.value.slice();
        if (list.length === 0) return { tested: 0, switchedTo: null, notice: '' };
        const concurrency = Math.min(6, Math.max(1, list.length));
        let cursor = 0;

        const worker = async () => {
            while (true) {
                const index = cursor++;
                if (index >= list.length) return;
                const node = list[index];
                setTesting(node.id, true);
                try {
                    const res = await proxyService.testLatency(node.url);
                    writeLatencyResult(node.id, res);
                } catch (error) {
                    writeLatencyResult(node.id, { success: false, latency: -1, error: error?.message || 'Error' });
                } finally {
                    setTesting(node.id, false);
                }
            }
        };

        await Promise.all(Array.from({ length: concurrency }, () => worker()));
        schedulePersistSettings();

        let switchedTo = null;
        let notice = '';
        if (settings.value.mode === 'single') {
            let best = null;
            let minLatency = Infinity;
            list.forEach((node) => {
                const current = settings.value.preProxies.find(x => x.id === node.id) || node;
                const latency = Number(current.latency);
                if (latency > 0 && latency < minLatency) {
                    minLatency = latency;
                    best = current;
                }
            });
            const previousSelectedId = settings.value.selectedId;
            if (best && best.id !== previousSelectedId) {
                settings.value.selectedId = best.id;
                notice = formatAutoSwitchNotice(best);
                lastAutoSwitchNotice.value = notice;
                switchedTo = best.id;
                schedulePersistSettings();
                try {
                    useUIStore().showAlert(notice);
                } catch (noticeError) {
                    console.warn('[ProxyStore] Failed to show auto-switch notice:', noticeError);
                }
            } else {
                lastAutoSwitchNotice.value = '';
            }
        }
        return { tested: list.length, switchedTo, notice };
    };

    const deleteProxy = async (id) => {
        settings.value.preProxies = settings.value.preProxies.filter(p => p.id !== id);
        await saveSettings();
    };

    const toggleProxy = async (id) => {
        const proxy = settings.value.preProxies.find(p => p.id === id);
        if (proxy) {
            proxy.enable = !proxy.enable;
            await saveSettings();
        }
    };

    const selectProxy = async (id) => {
        settings.value.selectedId = id;
        await saveSettings();
    };

    const syncSub = async (subId) => {
        const sub = settings.value.subscriptions.find(s => s.id === subId);
        if (!sub) return null;
        const res = await proxyService.syncSubscription(sub);
        if (res.success) {
            settings.value.preProxies = settings.value.preProxies.filter(p => p.groupId !== subId).concat(res.nodes);
            sub.lastUpdated = Date.now();
            await saveSettings();
        }
        return res;
    };

    const addSubscription = async (subData) => {
        const res = await proxyService.syncSubscription({ url: subData.url, id: subData.id });
        if (res.success) {
            subData.lastUpdated = Date.now();
            settings.value.subscriptions.push(subData);
            settings.value.preProxies = settings.value.preProxies.concat(res.nodes);
            await saveSettings();
            return {
                success: true,
                count: res.count,
                unsupportedInsecureCount: res.unsupportedInsecureCount || 0,
                invalidLines: res.invalidLines || [],
                invalidCount: res.invalidCount || 0
            };
        }
        return { success: false, error: res.error };
    };

    const updateSubscription = async (subData) => {
        const idx = settings.value.subscriptions.findIndex(s => s.id === subData.id);
        if (idx !== -1) {
            settings.value.subscriptions[idx] = { ...settings.value.subscriptions[idx], ...subData };
            const res = await syncSub(subData.id);
            if (res && !res.success) return res;
            await saveSettings();
            return {
                success: true,
                unsupportedInsecureCount: res?.unsupportedInsecureCount || 0,
                invalidLines: res?.invalidLines || [],
                invalidCount: res?.invalidCount || 0
            };
        }
        return { success: false, error: 'Not found' };
    };

    const deleteSub = async (subId) => {
        settings.value.subscriptions = settings.value.subscriptions.filter(s => s.id !== subId);
        settings.value.preProxies = settings.value.preProxies.filter(p => p.groupId !== subId);
        if (currentGroup.value === subId) currentGroup.value = 'manual';
        await saveSettings();
    };

    const batchAddProxy = async (text, groupId = 'manual') => {
        const report = analyzeProxyLines(text);
        batchValidationReport.value = report;
        if (report.validLines.length === 0) return 0;
        const newNodes = report.validLines.map(({ text: line }) => ({
            id: uuidv4(),
            remark: getProxyRemark(line) || 'Batch Node',
            url: line,
            enable: true,
            groupId
        }));
        settings.value.preProxies = [...settings.value.preProxies, ...newNodes];
        await saveSettings();
        return newNodes.length;
    };

    return {
        settings,
        currentGroup,
        testingIds,
        lastAutoSwitchNotice,
        batchValidationReport,
        modes,
        currentGroupNodes,
        manualNodes,
        subscriptions,
        proxyStatusText,
        proxyStatusStyle,
        loadSettings,
        saveSettings,
        flushPendingSave,
        switchGroup,
        testLatency,
        testCurrentGroup,
        deleteProxy,
        toggleProxy,
        selectProxy,
        syncSub,
        addSubscription,
        updateSubscription,
        deleteSub,
        batchAddProxy
    };
});
