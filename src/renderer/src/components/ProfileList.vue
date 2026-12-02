<template>
    <div class="profile-area">
        <div v-if="profiles.length === 0" class="empty-state">
            <div class="empty-icon">
                <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="4" width="18" height="14" rx="2" />
                    <path d="M3 9h18" />
                    <path d="M8 13h8" />
                    <path d="M8 21h8" />
                </svg>
            </div>
            <p class="empty-title">{{ emptyTitle }}</p>
            <p class="empty-sub">{{ emptySub }}</p>
        </div>

        <div v-else-if="viewMode === 'grid'" class="card-grid">
            <ProfileCard
                v-for="profile in profiles"
                :key="profile.id"
                :profile="profile"
                :is-running="profileStore.isRunning(profile.id)"
                :is-launching="profileStore.isLaunching(profile.id)"
                :is-selected="profileStore.isSelected(profile.id)"
            />
        </div>

        <div v-else class="table-card">
            <table class="profile-table">
                <colgroup>
                    <col style="width: 34px">
                    <col style="width: 40px">
                    <col>
                    <col style="width: 88px">
                    <col style="width: 104px">
                    <col style="width: 88px">
                    <col>
                    <col>
                    <col style="width: 190px">
                </colgroup>
                <thead>
                    <tr>
                        <th class="cell-select">
                            <input type="checkbox" :checked="allVisibleSelected" @change="toggleSelectAll">
                        </th>
                        <th class="cell-index">#</th>
                        <th>{{ $t('columnProfile') }}</th>
                        <th>{{ $t('columnStatus') }}</th>
                        <th>{{ $t('columnCookie') }}</th>
                        <th>{{ $t('columnTags') }}</th>
                        <th>{{ $t('columnProxy') }}</th>
                        <th>{{ $t('columnNotes') }}</th>
                        <th class="cell-actions">{{ $t('columnActions') }}</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="(profile, index) in profiles" :key="profile.id" :class="{ selected: profileStore.isSelected(profile.id) }">
                        <td class="cell-select">
                            <input type="checkbox" :checked="profileStore.isSelected(profile.id)" @change="profileStore.toggleSelected(profile.id)">
                        </td>
                        <td class="cell-index">{{ String(index + 1).padStart(2, '0') }}</td>
                        <td class="cell-profile">
                            <div class="profile-name-row">
                                <span class="profile-avatar" :style="avatarStyle(profile)">{{ avatarLetter(profile) }}</span>
                                <div class="profile-name-text">
                                    <span class="profile-name" :title="profile.name">{{ profile.name }}</span>
                                    <span class="profile-id" :title="profile.id">ID: {{ profile.id }}</span>
                                </div>
                            </div>
                        </td>
                        <td>
                            <span v-if="profileStore.isLaunching(profile.id)" class="status-chip launching">{{ $t('launchingStatus') }}</span>
                            <span v-else-if="profileStore.isRunning(profile.id)" class="status-chip running">
                                <span class="status-pulse"></span>{{ $t('runningStatus') }}
                            </span>
                            <span v-else class="status-chip idle">{{ $t('statusReady') }}</span>
                        </td>
                        <td>
                            <span v-if="cookieCountOf(profile) > 0" class="cookie-chip ready">{{ $t('cookieReady') }} · {{ cookieCountOf(profile) }}{{ $t('cookieUnit') }}</span>
                            <span v-else class="cookie-chip empty">{{ $t('cookieNone') }}</span>
                        </td>
                        <td class="cell-tags">
                            <div class="tag-list">
                                <span v-for="tag in visibleTags(profile)" :key="tag" class="tag-chip">{{ tag }}</span>
                                <span v-if="hiddenTagCount(profile) > 0" class="tag-more">+{{ hiddenTagCount(profile) }}</span>
                                <span v-if="(profile.tags || []).length === 0" class="tag-empty">—</span>
                            </div>
                        </td>
                        <td class="cell-proxy">
                            <div class="proxy-cell" :title="proxyLabel(profile)">
                                <span class="proxy-proto">{{ proxyProto(profile) }}</span>
                                <span class="proxy-host">{{ proxyHost(profile) }}</span>
                            </div>
                        </td>
                        <td class="cell-notes" :title="profile.notes || ''">{{ profile.notes || '—' }}</td>
                        <td class="cell-actions">
                            <div class="row-actions">
                                <button v-if="profileStore.isRunning(profile.id)" class="row-button outline" @click="handleClose(profile)">{{ $t('closeAction') }}</button>
                                <button v-else class="row-button primary" :disabled="profileStore.isLaunching(profile.id)" @click="handleOpen(profile)">{{ $t('openAction') }}</button>
                                <button v-if="profileStore.isRunning(profile.id)" class="icon-action" :title="$t('bringToFront')" @click="handleBringToFront(profile)">
                                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                        <rect x="3" y="3" width="13" height="13" rx="2" />
                                        <path d="M8 21h11a2 2 0 0 0 2-2V8" />
                                    </svg>
                                </button>
                                <button class="row-button outline" @click="handleEdit(profile)">{{ $t('editAction') }}</button>
                                <button class="icon-action" :title="$t('moreActions')" @click.stop="openMenu($event, profile)">
                                    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                                        <circle cx="5" cy="12" r="1.7" />
                                        <circle cx="12" cy="12" r="1.7" />
                                        <circle cx="19" cy="12" r="1.7" />
                                    </svg>
                                </button>
                            </div>
                        </td>
                    </tr>
                </tbody>
            </table>

            <div class="table-footer">
                <span>{{ $t('selectedSummary') }} {{ profileStore.selectedCount }} {{ $t('selectedUnit') }} / {{ $t('totalSummary') }} {{ profiles.length }} {{ $t('profileCountUnit') }}</span>
                <button v-if="profileStore.selectedCount > 0" class="footer-clear" @click="profileStore.clearSelection()">{{ $t('clearSelection') }}</button>
            </div>
        </div>

        <teleport to="body">
            <div v-if="menuProfile" class="context-menu" :style="menuStyle" @click.stop>
                <button class="context-item" @click="handleImportCookies(menuProfile)">{{ $t('menuImportCookies') }}</button>
                <button class="context-item" @click="handleExportCookies(menuProfile, 'json')">{{ $t('menuExportCookieJson') }}</button>
                <button class="context-item" @click="handleExportCookies(menuProfile, 'netscape')">{{ $t('menuExportCookieNetscape') }}</button>
                <button class="context-item" @click="handleClearCookies(menuProfile)">{{ $t('menuClearCookies') }}</button>
                <div class="context-divider"></div>
                <button class="context-item" @click="handleCopyId(menuProfile)">{{ $t('menuCopyId') }}</button>
                <button class="context-item danger" @click="handleDelete(menuProfile)">{{ $t('menuDelete') }}</button>
            </div>
        </teleport>
    </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { profileService } from '../services/profile.service';
import { promptCloudGuard, resolveCloudGuardError } from '../utils/cloudGuard';
import ProfileCard from './ProfileCard.vue';

const uiStore = useUIStore();
const profileStore = useProfileStore();
const cloudAuthStore = useCloudAuthStore();

const translate = (key) => (window.t ? window.t(key) : key);

const profiles = computed(() => profileStore.filteredProfiles);
const viewMode = computed(() => (profileStore.viewMode === 'grid' ? 'grid' : 'list'));

const menuProfile = ref(null);
const menuPosition = ref({ top: 0, left: 0 });

const menuStyle = computed(() => ({
    top: `${menuPosition.value.top}px`,
    left: `${menuPosition.value.left}px`
}));

const emptyTitle = computed(() => (profileStore.searchText ? translate('emptySearchTitle') : translate('emptyStateTitle')));
const emptySub = computed(() => (profileStore.searchText ? translate('emptySearchSub') : translate('emptyStateMsg')));

const allVisibleSelected = computed(() => {
    const ids = profiles.value.map(profile => profile.id);
    if (ids.length === 0) return false;
    return ids.every(id => profileStore.selectedIds.includes(id));
});

function toggleSelectAll() {
    profileStore.toggleSelectAllFiltered();
}

function avatarLetter(profile) {
    return String(profile.name || 'G').trim().charAt(0).toUpperCase() || 'G';
}

function avatarStyle(profile) {
    const palette = ['#2468F2', '#7B61FF', '#00A6A6', '#E37318', '#C4314B', '#2E7D32'];
    let hash = 0;
    const text = String(profile.name || profile.id || '');
    for (let index = 0; index < text.length; index += 1) hash = (hash * 31 + text.charCodeAt(index)) % 9973;
    return { background: palette[hash % palette.length] };
}

function cookieCountOf(profile) {
    return Math.max(0, Number(profile.cookieCount) || 0);
}

function visibleTags(profile) {
    return (profile.tags || []).filter(Boolean).slice(0, 2);
}

function hiddenTagCount(profile) {
    return Math.max(0, (profile.tags || []).filter(Boolean).length - 2);
}

function parseProxy(profile) {
    const raw = String(profile.proxyStr || '').trim();
    if (!raw) return { proto: '', host: '', direct: true };
    const separatorIndex = raw.indexOf('://');
    const proto = separatorIndex >= 0 ? raw.slice(0, separatorIndex).toUpperCase() : 'PROXY';
    const rest = separatorIndex >= 0 ? raw.slice(separatorIndex + 3) : raw;
    const withoutAuth = rest.includes('@') ? rest.slice(rest.lastIndexOf('@') + 1) : rest;
    const host = withoutAuth.split('/')[0].split('?')[0];
    return { proto, host, direct: false };
}

function proxyProto(profile) {
    const parsed = parseProxy(profile);
    return parsed.direct ? translate('proxyDirectTag') : parsed.proto;
}

function proxyHost(profile) {
    const parsed = parseProxy(profile);
    if (parsed.direct) return translate('proxyDirect');
    const remark = String(profile.preProxyRemark || '').trim();
    return remark || parsed.host || '—';
}

function proxyLabel(profile) {
    const parsed = parseProxy(profile);
    return parsed.direct ? translate('proxyDirect') : `${parsed.proto} ${parsed.host}`;
}

function requireLogin() {
    if (cloudAuthStore.isLoggedIn) return true;
    uiStore.openCloudAccount();
    return false;
}

async function handleOpen(profile) {
    if (!requireLogin()) return;
    const result = await profileService.launch(profile.id);
    if (result.success) return;
    const guardResult = resolveCloudGuardError(result.message);
    if (promptCloudGuard(uiStore, guardResult)) return;
    uiStore.showAlert(result.message);
}

async function handleClose(profile) {
    try {
        await profileService.stop(profile.id);
        await profileStore.loadProfiles();
    } catch (error) {
        uiStore.showAlert(error.message || String(error));
    }
}

async function handleBringToFront(profile) {
    await profileService.launch(profile.id);
}

function handleEdit(profile) {
    uiStore.openEditModal(profile.id);
}

function openMenu(event, profile) {
    const rect = event.currentTarget.getBoundingClientRect();
    const menuWidth = 188;
    const menuHeight = 264;
    const margin = 12;
    const maxLeft = window.innerWidth - menuWidth - margin;
    const preferredLeft = rect.right - menuWidth + 12;
    const left = Math.max(margin, Math.min(preferredLeft, maxLeft));
    const preferredTop = rect.bottom + 6;
    const maxTop = window.innerHeight - menuHeight - margin;
    const top = Math.max(margin, Math.min(preferredTop, maxTop));
    menuPosition.value = { top, left };
    menuProfile.value = profile;
}

function closeMenu() {
    menuProfile.value = null;
}

async function handleImportCookies(profile) {
    closeMenu();
    let rawText = '';
    try {
        rawText = await navigator.clipboard.readText();
    } catch {
        uiStore.showAlert(translate('cookieClipboardFailed'));
        return;
    }
    if (!String(rawText || '').trim()) {
        uiStore.showAlert(translate('cookieClipboardEmpty'));
        return;
    }
    try {
        const result = await profileService.importCookies(profile.id, rawText, '', true);
        await profileStore.loadProfiles();
        uiStore.showAlert(`${translate('cookieImportSuccess')} ${result?.cookieCount ?? 0}`);
    } catch (error) {
        uiStore.showAlert(`${translate('cookieImportFailed')} ${error.message || error}`);
    }
}

async function handleExportCookies(profile, format) {
    closeMenu();
    try {
        const result = await profileService.exportCookies(profile.id, format);
        const blobUrl = URL.createObjectURL(new Blob([result.content], { type: 'text/plain' }));
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = `${profile.id}-cookies.${format === 'netscape' ? 'txt' : 'json'}`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(blobUrl);
    } catch (error) {
        uiStore.showAlert(`${translate('cookieExportFailed')} ${error.message || error}`);
    }
}

async function handleClearCookies(profile) {
    closeMenu();
    uiStore.showConfirm(translate('cookieClearConfirm'), async () => {
        try {
            await profileService.clearCookies(profile.id);
            await profileStore.loadProfiles();
            uiStore.showAlert(translate('cookieClearSuccess'));
        } catch (error) {
            uiStore.showAlert(`${translate('cookieClearFailed')} ${error.message || error}`);
        }
    });
}

async function handleCopyId(profile) {
    closeMenu();
    try {
        await navigator.clipboard.writeText(profile.id);
        uiStore.showAlert(translate('copyIdSuccess'));
    } catch {
        uiStore.showAlert(translate('copyIdFailed'));
    }
}

function handleDelete(profile) {
    closeMenu();
    uiStore.showConfirm(translate('confirmDel'), async () => {
        await profileStore.deleteProfile(profile.id);
    });
}

function handleGlobalPointerDown(event) {
    if (event.target?.closest?.('.context-menu')) return;
    closeMenu();
}

function handleGlobalKeyDown(event) {
    if (event.key === 'Escape') closeMenu();
}

onMounted(() => {
    profileStore.loadProfiles();
    document.addEventListener('pointerdown', handleGlobalPointerDown);
    document.addEventListener('keydown', handleGlobalKeyDown);
});

onUnmounted(() => {
    document.removeEventListener('pointerdown', handleGlobalPointerDown);
    document.removeEventListener('keydown', handleGlobalKeyDown);
});
</script>

<style scoped>
.profile-area {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.empty-state {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    color: var(--text-muted);
}

.empty-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 64px;
    height: 64px;
    margin-bottom: 4px;
    color: var(--accent);
    background: var(--accent-soft);
    border-radius: 16px;
}

.empty-title {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-primary);
}

.empty-sub {
    margin: 0;
    font-size: 12px;
}

.table-card {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
    box-shadow: var(--shadow-card);
}

.profile-table {
    width: 100%;
    flex: 1 1 auto;
    border-collapse: collapse;
    table-layout: fixed;
}

.profile-table thead th {
    position: sticky;
    top: 0;
    z-index: 2;
    height: 36px;
    padding: 0 8px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-muted);
    text-align: left;
    white-space: nowrap;
    background: #FAFBFD;
    border-bottom: 1px solid var(--border);
}

.profile-table tbody td {
    height: 52px;
    padding: 0 8px;
    font-size: 12px;
    color: var(--text-primary);
    vertical-align: middle;
    border-bottom: 1px solid #F0F2F7;
    overflow: hidden;
}

.profile-table tbody tr:hover {
    background: var(--row-hover);
}

.profile-table tbody tr.selected {
    background: #F7FAFF;
}

.cell-select {
    text-align: center;
}

.cell-select input {
    width: 13px;
    height: 13px;
    margin: 0;
    cursor: pointer;
}

.cell-index {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px;
    color: var(--text-muted);
}

.cell-profile {
    min-width: 0;
}

.profile-name-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.profile-avatar {
    flex: 0 0 26px;
    width: 26px;
    height: 26px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    font-weight: 700;
    color: #FFFFFF;
    border-radius: 7px;
}

.profile-name-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.profile-name {
    font-size: 12.5px;
    font-weight: 600;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.profile-id {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 10.5px;
    color: var(--text-muted);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.status-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 20px;
    padding: 0 7px;
    font-size: 11px;
    font-weight: 500;
    border-radius: 4px;
    white-space: nowrap;
}

.status-chip.idle {
    color: var(--text-muted);
    background: #F2F4F8;
}

.status-chip.running {
    color: #087F23;
    background: var(--success-soft);
}

.status-chip.launching {
    color: #A15C00;
    background: var(--warning-soft);
}

.status-pulse {
    width: 5px;
    height: 5px;
    background: var(--success);
    border-radius: 50%;
}

.cookie-chip {
    display: inline-flex;
    align-items: center;
    height: 20px;
    padding: 0 7px;
    font-size: 11px;
    border-radius: 4px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
}

.cookie-chip.ready {
    color: #087F23;
    background: var(--success-soft);
}

.cookie-chip.empty {
    color: var(--text-muted);
    background: #F2F4F8;
}

.cell-tags {
    min-width: 0;
}

.tag-list {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    overflow: hidden;
}

.tag-chip {
    max-width: 64px;
    padding: 1px 6px;
    font-size: 10.5px;
    color: var(--accent);
    background: var(--accent-soft);
    border-radius: 4px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.tag-more {
    font-size: 10.5px;
    color: var(--text-muted);
}

.tag-empty {
    font-size: 11px;
    color: #C9CDD4;
}

.cell-proxy {
    min-width: 0;
}

.proxy-cell {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.proxy-proto {
    flex: 0 0 auto;
    padding: 1px 5px;
    font-size: 9.5px;
    font-weight: 600;
    color: var(--text-secondary);
    background: var(--tag-bg);
    border: 1px solid var(--tag-border);
    border-radius: 3px;
}

.proxy-host {
    font-size: 11.5px;
    color: var(--text-secondary);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.cell-notes {
    font-size: 11.5px;
    color: var(--text-muted);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.cell-actions {
    text-align: right;
    padding-right: 12px !important;
}

.row-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
}

.row-button {
    height: 26px;
    padding: 0 12px;
    font-size: 11.5px;
    flex: 0 0 auto;
}

.icon-action {
    width: 26px;
    height: 26px;
    padding: 0;
    flex: 0 0 26px;
    color: var(--text-muted);
    background: transparent;
    border: 1px solid var(--border);
    border-radius: 5px;
}

.icon-action:hover:not(:disabled) {
    color: var(--accent);
    background: var(--accent-soft);
    border-color: #B7CCFA;
}

.table-footer {
    flex: 0 0 38px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 12px;
    font-size: 11px;
    color: var(--text-muted);
    border-top: 1px solid var(--border);
}

.footer-clear {
    height: 22px;
    padding: 0 6px;
    font-size: 11px;
    color: var(--accent);
    background: transparent;
    border: none;
}

.footer-clear:hover:not(:disabled) {
    background: var(--accent-soft);
    border: none;
}

.card-grid {
    flex: 1 1 auto;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(268px, 1fr));
    grid-auto-rows: min-content;
    gap: 12px;
    padding-bottom: 16px;
    overflow-y: auto;
    align-content: start;
}

.context-menu {
    position: fixed;
    z-index: 3000;
    width: 188px;
    padding: 4px;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    box-shadow: var(--shadow-pop);
}

.context-item {
    display: flex;
    align-items: center;
    width: 100%;
    height: 30px;
    padding: 0 10px;
    font-size: 12px;
    font-weight: 400;
    color: var(--text-primary);
    text-align: left;
    background: transparent;
    border: none;
    border-radius: 5px;
    justify-content: flex-start;
}

.context-item:hover:not(:disabled) {
    background: var(--accent-soft);
    border: none;
}

.context-item.danger {
    color: var(--danger);
}

.context-item.danger:hover:not(:disabled) {
    background: var(--danger-soft);
}

.context-divider {
    height: 1px;
    margin: 4px 6px;
    background: var(--border);
}
</style>
