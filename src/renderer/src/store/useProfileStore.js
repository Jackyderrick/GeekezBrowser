import { defineStore } from 'pinia';
import { ref, computed, watch } from 'vue';
import { profileService } from '../services/profile.service';
import { classifyLaunchFailure } from '../utils/batchLaunch';
import { useUIStore } from './useUIStore';

export const STATUS_FILTER_VALUES = ['all', 'running', 'idle', 'unbound-proxy'];
export const SORT_MODE_VALUES = ['default', 'name', 'recent', 'running-first'];

export function normalizeSearchText(value) {
    return String(value || '').trim().toLowerCase();
}

export function profileMatchesSearch(profile, rawText) {
    const text = normalizeSearchText(rawText);
    if (!text) return true;
    const tags = Array.isArray(profile?.tags) ? profile.tags : [];
    return String(profile?.name || '').toLowerCase().includes(text) ||
        String(profile?.id || '').toLowerCase().includes(text) ||
        String(profile?.notes || '').toLowerCase().includes(text) ||
        tags.some(tag => String(tag || '').toLowerCase().includes(text));
}

export function profileMatchesStatus(profile, statusFilter, runningIds = []) {
    const runningSet = new Set(Array.isArray(runningIds) ? runningIds : []);
    if (statusFilter === 'running') return runningSet.has(profile?.id);
    if (statusFilter === 'idle') return !runningSet.has(profile?.id);
    if (statusFilter === 'unbound-proxy') return !String(profile?.proxyStr || '').trim();
    return true;
}

export function profileMatchesTag(profile, selectedTag) {
    if (!selectedTag) return true;
    const tags = Array.isArray(profile?.tags) ? profile.tags.filter(Boolean) : [];
    if (selectedTag === '__untagged__') return tags.length === 0;
    return tags.includes(selectedTag);
}

export function filterProfilesForList({ profiles = [], searchText = '', selectedTag = '', statusFilter = 'all', runningIds = [] } = {}) {
    return (Array.isArray(profiles) ? profiles : []).filter(profile =>
        profileMatchesTag(profile, selectedTag) &&
        profileMatchesStatus(profile, statusFilter, runningIds) &&
        profileMatchesSearch(profile, searchText)
    );
}

export function sortProfilesForList(profiles = [], sortMode = 'default', runningIds = []) {
    const list = Array.isArray(profiles) ? profiles.slice() : [];
    if (sortMode === 'name') {
        return list.sort((a, b) => String(a?.name || '').localeCompare(String(b?.name || ''), undefined, { sensitivity: 'base' }));
    }
    if (sortMode === 'recent') {
        return list.sort((a, b) => (Number(b?.createdAt) || 0) - (Number(a?.createdAt) || 0));
    }
    if (sortMode === 'running-first') {
        const runningSet = new Set(Array.isArray(runningIds) ? runningIds : []);
        return list.sort((a, b) => Number(runningSet.has(b?.id)) - Number(runningSet.has(a?.id)));
    }
    return list;
}

export function matchProxyNodeForProfile(profile, nodes = []) {
    const proxyStr = String(profile?.proxyStr || '').trim();
    if (!proxyStr) return null;
    const list = Array.isArray(nodes) ? nodes : [];
    return list.find(node => String(node?.url || '').trim() === proxyStr) || null;
}

export function resolveProxyLatencyState(node) {
    if (!node) return 'unmatched';
    const latency = Number(node.latency);
    if (Number.isFinite(latency) && latency > 0) return 'ok';
    if (Number.isFinite(latency) && latency < 0) return 'failed';
    return 'untested';
}

export function normalizeTagInput(rawText) {
    const parts = Array.isArray(rawText) ? rawText : String(rawText || '').split(/[,，\n;；]+/);
    const seen = new Set();
    const result = [];
    parts.forEach(part => {
        const tag = String(part || '').trim();
        if (!tag || seen.has(tag)) return;
        seen.add(tag);
        result.push(tag);
    });
    return result;
}

export function mergeBatchTags(existingTags = [], inputTags = [], mode = 'add') {
    const normalizedInput = normalizeTagInput(inputTags);
    if (mode === 'replace') return normalizedInput;
    const base = Array.isArray(existingTags) ? existingTags.map(tag => String(tag || '').trim()).filter(Boolean) : [];
    const seen = new Set(base);
    const merged = [...base];
    normalizedInput.forEach(tag => {
        if (seen.has(tag)) return;
        seen.add(tag);
        merged.push(tag);
    });
    return merged;
}

export function partitionBatchProxyTargets(profiles = [], ids = [], runningIds = []) {
    const runningSet = new Set(Array.isArray(runningIds) ? runningIds : []);
    const idSet = new Set((Array.isArray(ids) ? ids : []).map(id => String(id || '')).filter(Boolean));
    const profileById = new Map((Array.isArray(profiles) ? profiles : []).map(profile => [profile.id, profile]));
    const updatableIds = [];
    const skippedRunningIds = [];
    Array.from(idSet).forEach(id => {
        if (!profileById.has(id)) return;
        if (runningSet.has(id)) skippedRunningIds.push(id);
        else updatableIds.push(id);
    });
    return { updatableIds, skippedRunningIds };
}

export function summarizeCookieExportEntries(entries = []) {
    const succeededIds = [];
    const failedItems = [];
    const bundle = {};
    (Array.isArray(entries) ? entries : []).forEach(entry => {
        const id = String(entry?.id || '').trim();
        if (!id) return;
        if (entry?.success === true) {
            succeededIds.push(id);
            bundle[id] = Array.isArray(entry?.cookies) ? entry.cookies : [];
            return;
        }
        failedItems.push({
            id,
            name: String(entry?.name || '').trim() || `#${id.slice(0, 8)}`,
            message: String(entry?.message || '').trim()
        });
    });
    return {
        total: succeededIds.length + failedItems.length,
        succeededIds,
        failedItems,
        bundle
    };
}

export async function runBatchCookieExport(targets = [], exporter, format = 'json') {
    const entries = [];
    for (const target of Array.isArray(targets) ? targets : []) {
        const id = String(target?.id || target || '').trim();
        if (!id) continue;
        try {
            const result = await exporter(id, format);
            const parsed = JSON.parse(result?.content || '[]');
            entries.push({
                id,
                name: String(target?.name || '').trim(),
                success: true,
                cookies: Array.isArray(parsed) ? parsed : []
            });
        } catch (error) {
            entries.push({
                id,
                name: String(target?.name || '').trim(),
                success: false,
                message: String(error?.message || error || 'export failed')
            });
        }
    }
    return summarizeCookieExportEntries(entries);
}

export const useProfileStore = defineStore('profile', () => {
    const profiles = ref([]);
    const profilesLoaded = ref(false);
    const runningIds = ref([]);
    const launchingIds = ref([]);
    const windowSlots = ref({});
    const recentLaunchFailures = ref({});
    const searchText = ref('');
    const selectedTag = ref('');
    const statusFilter = ref('all');
    const sortMode = ref('default');
    const selectedIds = ref([]);
    const viewMode = ref(localStorage.getItem('geekez_view') || 'list');

    const translate = (key) => (window.t ? window.t(key) : key);

    const syncRuntimeState = async () => {
        try {
            const runtimeState = await profileService.getRuntimeState();
            runningIds.value = runtimeState?.runningIds || await profileService.getRunningIds();
            launchingIds.value = runtimeState?.launchingIds || [];
            windowSlots.value = runtimeState?.windowSlots && typeof runtimeState.windowSlots === 'object'
                ? runtimeState.windowSlots
                : {};
            const runningSet = new Set(runningIds.value);
            const failureIds = Object.keys(recentLaunchFailures.value);
            if (failureIds.some(id => runningSet.has(id))) {
                const nextFailures = {};
                failureIds.forEach(id => {
                    if (!runningSet.has(id)) nextFailures[id] = recentLaunchFailures.value[id];
                });
                recentLaunchFailures.value = nextFailures;
            }
        } catch (e) {
            console.error('Failed to sync runtime state:', e);
        }
    };

    watch(() => runningIds.value.join(','), () => {
        syncRuntimeState();
    });

    const loadProfiles = async () => {
        try {
            profiles.value = await profileService.loadProfiles();
            profilesLoaded.value = true;
            await syncRuntimeState();
            const profileIdSet = new Set(profiles.value.map(p => p.id));
            selectedIds.value = selectedIds.value.filter(id => profileIdSet.has(id));
            const failureKeys = Object.keys(recentLaunchFailures.value);
            if (failureKeys.length) {
                const nextFailures = {};
                failureKeys.forEach(id => {
                    if (profileIdSet.has(id)) nextFailures[id] = recentLaunchFailures.value[id];
                });
                recentLaunchFailures.value = nextFailures;
            }
        } catch (e) {
            console.error('Failed to load profiles:', e);
        }
    };

    const toggleViewMode = () => {
        viewMode.value = viewMode.value === 'list' ? 'grid' : 'list';
        localStorage.setItem('geekez_view', viewMode.value);
    };

    const setSearchText = (text) => {
        searchText.value = text;
    };

    const setSelectedTag = (tag) => {
        selectedTag.value = tag || '';
    };

    const setStatusFilter = (value) => {
        statusFilter.value = STATUS_FILTER_VALUES.includes(value) ? value : 'all';
    };

    const setSortMode = (value) => {
        sortMode.value = SORT_MODE_VALUES.includes(value) ? value : 'default';
    };

    const filteredProfiles = computed(() => {
        const filtered = filterProfilesForList({
            profiles: profiles.value,
            searchText: searchText.value,
            selectedTag: selectedTag.value,
            statusFilter: statusFilter.value,
            runningIds: runningIds.value
        });
        return sortProfilesForList(filtered, sortMode.value, runningIds.value);
    });

    const availableTags = computed(() => {
        const tagSet = new Set();
        profiles.value.forEach(profile => {
            (profile.tags || []).forEach(tag => {
                if (tag) tagSet.add(tag);
            });
        });
        return Array.from(tagSet).sort((a, b) => a.localeCompare(b));
    });

    const selectedCount = computed(() => selectedIds.value.length);

    const isSelected = (id) => selectedIds.value.includes(id);

    const toggleSelected = (id, forceValue = null) => {
        const has = selectedIds.value.includes(id);
        const shouldSelect = forceValue === null ? !has : !!forceValue;
        if (shouldSelect && !has) selectedIds.value.push(id);
        if (!shouldSelect && has) selectedIds.value = selectedIds.value.filter(item => item !== id);
    };

    const clearSelection = () => {
        selectedIds.value = [];
    };

    const toggleSelectAllFiltered = () => {
        const filteredIds = filteredProfiles.value.map(profile => profile.id);
        const allSelected = filteredIds.length > 0 && filteredIds.every(id => selectedIds.value.includes(id));
        if (allSelected) {
            selectedIds.value = selectedIds.value.filter(id => !filteredIds.includes(id));
            return;
        }
        const next = new Set(selectedIds.value);
        filteredIds.forEach(id => next.add(id));
        selectedIds.value = Array.from(next);
    };

    const isRunning = (id) => runningIds.value.includes(id);
    const isLaunching = (id) => launchingIds.value.includes(id);
    const windowSlotOf = (id) => {
        const entry = windowSlots.value[id];
        const slot = Number(entry?.slot);
        return Number.isFinite(slot) && slot > 0 ? slot : 0;
    };

    const launchFailureOf = (id) => recentLaunchFailures.value[id] || null;

    const recordLaunchFailure = (profileId, failure = {}) => {
        if (!profileId) return;
        const profile = profiles.value.find(item => item.id === profileId) || null;
        const rawMessage = String(failure.rawMessage ?? failure.message ?? '');
        const diagnostic = failure.diagnostic || null;
        const classified = classifyLaunchFailure(rawMessage, translate, {
            diagnostic,
            profileExists: Boolean(profile)
        });
        recentLaunchFailures.value = {
            ...recentLaunchFailures.value,
            [profileId]: {
                rawMessage,
                diagnostic,
                summary: classified.reason || translate('batchLaunchUnknownError'),
                category: classified.category,
                categoryLabel: classified.categoryLabel,
                code: classified.code,
                at: Date.now()
            }
        };
    };

    const clearLaunchFailure = (profileId) => {
        if (!profileId || !recentLaunchFailures.value[profileId]) return;
        const next = { ...recentLaunchFailures.value };
        delete next[profileId];
        recentLaunchFailures.value = next;
    };

    const openRecentLaunchFailure = (profileOrId) => {
        const id = String(typeof profileOrId === 'object' ? profileOrId?.id : profileOrId || '').trim();
        const failure = recentLaunchFailures.value[id];
        if (!id || !failure) return false;
        const profile = profiles.value.find(item => item.id === id) || (typeof profileOrId === 'object' ? profileOrId : null);
        useUIStore().openSingleLaunchFailure(profile || id, {
            rawMessage: failure.rawMessage,
            diagnostic: failure.diagnostic || null
        });
        return true;
    };

    const launchProfile = async (profileOrId, launchOptions = {}) => {
        const profileId = String(typeof profileOrId === 'object' ? profileOrId?.id : profileOrId || '').trim();
        if (!profileId) return { success: false, message: 'Profile not found', diagnostic: null };
        const result = await profileService.launch(profileId, launchOptions);
        if (result?.success) {
            clearLaunchFailure(profileId);
            if (!runningIds.value.includes(profileId)) runningIds.value.push(profileId);
            launchingIds.value = launchingIds.value.filter(id => id !== profileId);
            await syncRuntimeState();
            return result;
        }
        recordLaunchFailure(profileId, {
            rawMessage: result?.message || '',
            diagnostic: result?.diagnostic || null
        });
        return result;
    };

    const stopProfile = async (profileOrId) => {
        const profileId = String(typeof profileOrId === 'object' ? profileOrId?.id : profileOrId || '').trim();
        if (!profileId) return false;
        const stopped = await profileService.stop(profileId);
        await syncRuntimeState();
        return stopped;
    };

    const stopAllRunningProfiles = async () => {
        const ids = [...runningIds.value];
        if (ids.length === 0) return { stoppedCount: 0 };
        const result = await profileService.stopBatch(ids);
        await syncRuntimeState();
        return result || { stoppedCount: 0 };
    };

    const focusProfileWindow = async (profileOrId, options = {}) => {
        const profileId = String(typeof profileOrId === 'object' ? profileOrId?.id : profileOrId || '').trim();
        if (!profileId) return { success: false, focused: false, error: 'profile-not-found' };
        return await profileService.focusProfileWindow({ profileId, center: options.center === true });
    };

    const arrangeProfileWindows = async (options = {}) => {
        const result = await profileService.arrangeProfileWindows(options || {});
        await syncRuntimeState();
        return result || { success: false, error: 'empty-response' };
    };

    const batchUpdateProxy = async (ids = [], nextProxyStr = '') => {
        const partition = partitionBatchProxyTargets(profiles.value, ids, runningIds.value);
        const normalizedProxyStr = String(nextProxyStr || '').trim();
        const updatedIds = [];
        const failedItems = [];
        for (const id of partition.updatableIds) {
            const profile = profiles.value.find(item => item.id === id);
            if (!profile) continue;
            try {
                await profileService.updateProfile({ ...profile, proxyStr: normalizedProxyStr });
                updatedIds.push(id);
            } catch (error) {
                failedItems.push({ id, name: profile.name || `#${id.slice(0, 8)}`, message: String(error?.message || error || '') });
            }
        }
        if (updatedIds.length) await loadProfiles();
        return {
            updatedIds,
            skippedRunningIds: partition.skippedRunningIds,
            failedItems
        };
    };

    const batchUpdateTags = async (ids = [], tagsInput = [], mode = 'add') => {
        const targetIds = Array.from(new Set((Array.isArray(ids) ? ids : []).map(id => String(id || '')).filter(Boolean)));
        const updatedIds = [];
        const failedItems = [];
        for (const id of targetIds) {
            const profile = profiles.value.find(item => item.id === id);
            if (!profile) continue;
            const nextTags = mergeBatchTags(profile.tags, tagsInput, mode);
            try {
                await profileService.updateProfile({ ...profile, tags: nextTags });
                updatedIds.push(id);
            } catch (error) {
                failedItems.push({ id, name: profile.name || `#${id.slice(0, 8)}`, message: String(error?.message || error || '') });
            }
        }
        if (updatedIds.length) await loadProfiles();
        return { updatedIds, failedItems };
    };

    const exportSelectedCookies = async (ids = [], format = 'json') => {
        const idSet = new Set((Array.isArray(ids) ? ids : []).map(id => String(id || '')).filter(Boolean));
        const targets = profiles.value
            .filter(profile => idSet.has(profile.id))
            .map(profile => ({ id: profile.id, name: profile.name || `#${String(profile.id).slice(0, 8)}` }));
        return await runBatchCookieExport(targets, (profileId, exportFormat) => profileService.exportCookies(profileId, exportFormat), format);
    };

    const createProfile = async (data) => {
        try {
            await profileService.saveProfile(data);
            await loadProfiles();
        } catch (e) {
            console.error('Failed to create profile:', e);
            throw e;
        }
    };

    const updateProfile = async (profile) => {
        try {
            await profileService.updateProfile(profile);
            await loadProfiles();
        } catch (e) {
            console.error('Failed to update profile:', e);
            throw e;
        }
    };

    const deleteProfile = async (id) => {
        try {
            const result = await profileService.deleteProfile(id);
            if (result?.success !== false) {
                await loadProfiles();
            }
            return result;
        } catch (e) {
            console.error('Failed to delete profile:', e);
            throw e;
        }
    };

    const reorderProfiles = async (orderedIds = []) => {
        const currentIds = profiles.value.map(profile => profile.id);
        const nextIds = orderedIds.filter(id => currentIds.includes(id));
        const missingIds = currentIds.filter(id => !nextIds.includes(id));
        const finalIds = [...nextIds, ...missingIds];
        if (finalIds.length !== currentIds.length) return false;

        const byId = new Map(profiles.value.map(profile => [profile.id, profile]));
        const previousProfiles = profiles.value;
        profiles.value = finalIds.map(id => byId.get(id)).filter(Boolean);

        try {
            const result = await profileService.reorderProfiles(finalIds);
            if (!result) throw new Error('reorder failed');
            await loadProfiles();
            return true;
        } catch (e) {
            profiles.value = previousProfiles;
            console.error('Failed to reorder profiles:', e);
            throw e;
        }
    };

    return {
        profiles,
        runningIds,
        launchingIds,
        windowSlots,
        recentLaunchFailures,
        searchText,
        selectedTag,
        statusFilter,
        sortMode,
        selectedIds,
        viewMode,
        syncRuntimeState,
        loadProfiles,
        profilesLoaded,
        toggleViewMode,
        setSearchText,
        setSelectedTag,
        setStatusFilter,
        setSortMode,
        filteredProfiles,
        availableTags,
        selectedCount,
        isSelected,
        toggleSelected,
        clearSelection,
        toggleSelectAllFiltered,
        isRunning,
        isLaunching,
        windowSlotOf,
        launchFailureOf,
        recordLaunchFailure,
        clearLaunchFailure,
        openRecentLaunchFailure,
        launchProfile,
        stopProfile,
        stopAllRunningProfiles,
        focusProfileWindow,
        arrangeProfileWindows,
        batchUpdateProxy,
        batchUpdateTags,
        exportSelectedCookies,
        createProfile,
        updateProfile,
        deleteProfile,
        reorderProfiles
    };
});
