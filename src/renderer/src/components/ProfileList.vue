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
            <button v-if="!profileStore.searchText" class="primary empty-create" type="button" data-action="empty-create-profile" @click="handleEmptyCreate">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                </svg>
                <span>{{ $t('newProfile') }}</span>
            </button>
        </div>

        <div v-else-if="viewMode === 'grid'" class="card-grid">
            <ProfileCard
                v-for="profile in profiles"
                :key="profile.id"
                :profile="profile"
                :is-running="profileStore.isRunning(profile.id)"
                :is-launching="profileStore.isLaunching(profile.id)"
                :is-selected="profileStore.isSelected(profile.id)"
                :kernel-label="kernelLabel"
                @open-menu="handleCardMenu"
                @bring-to-front="handleBringToFront(profile)"
            />
        </div>

        <div v-else class="table-card">
            <div ref="tableViewport" class="table-scroll" @scroll.passive="scrollOffset = $event.target.scrollTop">
                <table class="profile-table" :aria-rowcount="profiles.length + 1">
                <colgroup>
                    <col class="col-select">
                    <col class="col-profile">
                    <col class="col-status">
                    <col class="col-proxy">
                    <col class="col-tags">
                    <col class="col-cookie">
                    <col class="col-actions">
                </colgroup>
                <thead>
                    <tr>
                        <th class="cell-select col-select">
                            <input type="checkbox" :checked="allVisibleSelected" @change="toggleSelectAll">
                        </th>
                        <th class="col-profile">{{ $t('columnProfile') }}</th>
                        <th class="col-status">{{ $t('columnStatus') }}</th>
                        <th class="col-proxy">{{ $t('columnProxy') }}</th>
                        <th class="cell-tags col-tags">{{ $t('columnTags') }}</th>
                        <th class="col-cookie">{{ $t('columnCookie') }}</th>
                        <th class="cell-actions col-actions">{{ $t('columnActions') }}</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-if="firstRow" aria-hidden="true"><td colspan="7" :style="{ height: firstRow * rowHeight + 'px', border: 0 }"></td></tr>
                    <tr v-for="(profile, index) in visibleRows" :aria-rowindex="firstRow + index + 2" :key="profile.id" :class="{ selected: profileStore.isSelected(profile.id) }">
                        <td class="cell-select col-select">
                            <input type="checkbox" :checked="profileStore.isSelected(profile.id)" @change="profileStore.toggleSelected(profile.id)">
                        </td>
                        <td class="cell-profile col-profile">
                            <div class="profile-name-row">
                                <span class="profile-avatar" :class="{ accent: profileStore.isRunning(profile.id) || profileStore.isSelected(profile.id) }">{{ avatarLetter(profile) }}</span>
                                <div class="profile-name-text">
                                    <div class="profile-name-line">
                                        <span class="profile-name" :title="profile.name">{{ profile.name }}</span>
                                        <span class="kernel-chip" :title="$t('listUxKernelChipTitle')">{{ kernelLabel }}</span>
                                    </div>
                                    <div class="profile-sub-line">
                                        <span class="profile-id">#{{ shortId(profile.id) }}</span>
                                        <span v-if="notesSummary(profile)" class="profile-notes-summary" :title="profile.notes">{{ notesSummary(profile) }}</span>
                                        <button
                                            v-if="accountSummaryOf(profile).hasAccount"
                                            type="button"
                                            class="account-vault-row-chip"
                                            data-action="open-account-vault"
                                            :title="accountSummaryTitle(profile)"
                                            @click.stop="handleOpenAccountVault(profile)"
                                        >
                                            <span class="account-vault-row-platform">{{ accountSummaryOf(profile).platform || $t('accountVaultTagAccount') }}</span>
                                            <span v-if="accountSummaryOf(profile).username" class="account-vault-row-username">{{ accountSummaryOf(profile).username }}</span>
                                            <span v-if="accountSummaryOf(profile).hasTotp" class="account-vault-row-tag">{{ $t('accountVaultTagTotp') }}</span>
                                        </button>
                                        <button
                                            v-if="accountSummaryOf(profile).hasTotp"
                                            type="button"
                                            class="account-vault-row-copy"
                                            data-action="copy-totp-code"
                                            @click.stop="handleCopyTotp(profile)"
                                        >{{ totpLabel(profile) }}</button>
                                        <span v-if="totpFeedback(profile)" class="account-vault-row-feedback" role="status">{{ totpFeedback(profile) }}</span>
                                    </div>
                                </div>
                            </div>
                        </td>
                        <td class="col-status">
                            <div class="status-cell">
                            <span v-if="profileStore.isLaunching(profile.id)" class="status-chip launching">{{ $t('launchingStatus') }}</span>
                            <button v-else-if="profileStore.isRunning(profile.id)" class="status-chip running" type="button" :title="runningStatusTitle(profile)" data-action="bring-to-front" @click="handleBringToFront(profile)">
                                <span class="status-dot"></span>{{ $t('runningStatus') }}
                            </button>
                            <button v-if="profileStore.isRunning(profile.id) && profileStore.windowSlotOf(profile.id)" class="window-slot-badge window-badge-button" type="button" data-action="focus-window-badge" :title="runningStatusTitle(profile)" :aria-label="badgeAriaLabel(profile)" @click="handleFocusProfileWindow(profile, false)">#{{ profileStore.windowSlotOf(profile.id) }}</button>
                            <template v-else-if="failureOf(profile)">
                                <div class="failure-stack">
                                    <button class="status-chip failed" type="button" data-action="recent-launch-failure" :title="failureOf(profile).summary" @click="handleOpenRecentFailure(profile)">
                                        <span class="status-dot"></span>{{ $t('listUxRecentLaunchFailed') }}
                                    </button>
                                    <button class="retry-link" type="button" data-action="retry-launch-failure" :title="$t('listUxRetryLaunchTitle')" @click="handleOpenRecentFailure(profile)">{{ $t('listUxRetryLaunch') }}</button>
                                </div>
                            </template>
                            <span v-else class="status-chip idle">
                                <span class="status-dot"></span>{{ $t('statusReady') }}
                            </span>
                            </div>
                        </td>
                        <td class="cell-proxy col-proxy">
                            <div class="proxy-cell" :title="proxyView(profile).title">
                                <span class="proxy-proto">{{ proxyView(profile).proto }}</span>
                                <span v-if="!proxyView(profile).direct" class="proxy-host">{{ proxyView(profile).host }}</span>
                                <span v-if="proxyView(profile).matched" class="latency-chip" :class="proxyView(profile).latencyState">{{ proxyView(profile).latencyText }}</span>
                            </div>
                        </td>
                        <td class="cell-tags col-tags">
                            <div class="tag-list">
                                <span v-for="tag in visibleTags(profile)" :key="tag" class="tag-chip">{{ tag }}</span>
                                <span v-if="hiddenTagCount(profile) > 0" class="tag-more">+{{ hiddenTagCount(profile) }}</span>
                                <span v-if="(profile.tags || []).length === 0" class="tag-empty">—</span>
                            </div>
                        </td>
                        <td class="cell-cookie col-cookie">
                            <span v-if="cookieCountOf(profile) > 0" class="cookie-chip ready">
                                <svg class="cookie-check" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                                    <circle cx="12" cy="12" r="9" />
                                    <path d="m8.4 12.2 2.5 2.5 4.7-5" />
                                </svg>
                                <span class="cookie-count">{{ cookieCountOf(profile) }}{{ $t('cookieUnit') }}</span>
                            </span>
                            <span v-else class="cookie-chip empty">{{ $t('cookieNone') }}</span>
                        </td>
                        <td class="cell-actions col-actions">
                            <div class="row-actions">
                                <button v-if="profileStore.isRunning(profile.id)" class="row-button primary" data-action="bring-to-front" :title="runningStatusTitle(profile)" @click="handleBringToFront(profile)">{{ bringToFrontLabel(profile) }}</button>
                                <button v-else class="row-button primary" :disabled="profileStore.isLaunching(profile.id)" @click="handleOpen(profile)">{{ $t('openAction') }}</button>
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
                    <tr v-if="lastRow < profiles.length" aria-hidden="true"><td colspan="7" :style="{ height: (profiles.length - lastRow) * rowHeight + 'px', border: 0 }"></td></tr>
                </tbody>
                </table>
            </div>

            <div class="table-footer">
                <span>{{ $t('selectedSummary') }} <span class="footer-value">{{ profileStore.selectedCount }}</span> {{ $t('selectedUnit') }} / {{ $t('totalSummary') }} <span class="footer-value">{{ profiles.length }}</span> {{ $t('profileCountUnit') }}</span>
                <button v-if="profileStore.selectedCount > 0" class="footer-clear" @click="profileStore.clearSelection()">{{ $t('clearSelection') }}</button>
            </div>
        </div>

        <teleport to="body">
            <div v-if="menuProfile" class="context-menu" :style="menuStyle" @click.stop>
                <button v-if="profileStore.isRunning(menuProfile.id)" class="context-item" @click="handleClose(menuProfile)">{{ $t('closeAction') }}</button>
                <button v-if="profileStore.isRunning(menuProfile.id)" class="context-item" @click="handleFocusProfileWindow(menuProfile, false)">{{ $t('bringToFront') }}</button>
                <button v-if="profileStore.isRunning(menuProfile.id)" class="context-item" data-action="center-profile-window" @click="handleFocusProfileWindow(menuProfile, true)">{{ $t('windowGridCenterFocus') }}</button>
                <button v-if="hasChangeIpUrl(menuProfile)" class="context-item" data-action="menu-refresh-proxy-ip" @click="handleRefreshProxyIp(menuProfile)">{{ $t('ipRefreshMenuAction') }}</button>
                <div v-if="profileStore.isRunning(menuProfile.id) || hasChangeIpUrl(menuProfile)" class="context-divider"></div>
                <button class="context-item" @click="handleImportCookies(menuProfile)">{{ $t('menuImportCookies') }}</button>
                <button class="context-item" @click="handleExportCookies(menuProfile, 'json')">{{ $t('menuExportCookieJson') }}</button>
                <button class="context-item" @click="handleExportCookies(menuProfile, 'netscape')">{{ $t('menuExportCookieNetscape') }}</button>
                <button class="context-item" @click="handleClearCookies(menuProfile)">{{ $t('menuClearCookies') }}</button>
                <button class="context-item" data-action="menu-account-vault" @click="handleOpenAccountVault(menuProfile)">{{ $t('accountVaultMenuOpen') }}</button>
                <button v-if="accountSummaryOf(menuProfile).hasTotp" class="context-item" data-action="menu-copy-totp" @click="handleCopyTotp(menuProfile)">{{ $t('accountVaultMenuCopyTotp') }}</button>
                <div class="context-divider"></div>
                <button class="context-item" @click="handleFingerprintCheck(menuProfile)">{{ $t('menuFingerprintCheck') }}</button>
                <button class="context-item" @click="handleCopyId(menuProfile)">{{ $t('menuCopyId') }}</button>
                <button class="context-item danger" @click="handleDelete(menuProfile)">{{ $t('menuDelete') }}</button>
            </div>
        </teleport>
    </div>
</template>

<script setup>
import { translateWithParams } from '../utils/translateWithParams';
import { formatProxyLatency } from '../utils/formatProxyLatency';
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore, matchProxyNodeForProfile, resolveProxyLatencyState } from '../store/useProfileStore';
import { useProxyStore } from '../store/useProxyStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useAccountVaultStore } from '../store/useAccountVaultStore';
import { profileService } from '../services/profile.service';
import ProfileCard from './ProfileCard.vue';

const uiStore = useUIStore();
const profileStore = useProfileStore();
const proxyStore = useProxyStore();
const cloudAuthStore = useCloudAuthStore();
const settingsStore = useSettingsStore();
const accountVaultStore = useAccountVaultStore();

const translate = (key) => (window.t ? window.t(key) : key);
const totpStates = reactive({});
const totpTimers = new Map();

function accountSummaryOf(profile) {
    return accountVaultStore.summaryOf(profile?.id);
}

function accountSummaryTitle(profile) {
    const summary = accountSummaryOf(profile);
    return [summary.platform, summary.username, summary.hasTotp ? translate('accountVaultTagTotp') : ''].filter(Boolean).join(' · ');
}

function totpFeedback(profile) {
    return String(totpStates[profile?.id]?.feedback || '');
}

function totpLabel(profile) {
    const state = totpStates[profile?.id];
    if (state?.code && state.remainingSeconds > 0) return `${state.code} · ${state.remainingSeconds}s`;
    return translate('accountVaultQuickTotp');
}

function stopTotpTimer(profileId) {
    const timer = totpTimers.get(profileId);
    if (timer !== undefined) {
        clearInterval(timer);
        totpTimers.delete(profileId);
    }
}

function handleOpenAccountVault(profile) {
    closeMenu();
    if (!profile?.id) return;
    uiStore.openAccountVaultModal(profile.id);
}

async function handleCopyTotp(profile) {
    closeMenu();
    const profileId = String(profile?.id || '').trim();
    if (!profileId) return;
    const result = await accountVaultStore.fetchTotp(profileId);
    if (!result || result.success === false || !/^\d{6,8}$/.test(String(result.code || ''))) {
        uiStore.showAlert(translate('accountVaultTotpUnavailable'));
        return;
    }
    const code = String(result.code);
    const remainingSeconds = Math.max(1, Number(result.remainingSeconds) || 30);
    const entry = {
        code,
        remainingSeconds,
        expiresAt: Date.now() + remainingSeconds * 1000,
        feedback: ''
    };
    try {
        await navigator.clipboard.writeText(code);
        entry.feedback = String(translate('accountVaultCopiedCode')).replace('{code}', code);
    } catch {
        entry.feedback = translate('accountVaultCopyFailed');
    }
    totpStates[profileId] = entry;
    stopTotpTimer(profileId);
    totpTimers.set(profileId, setInterval(() => {
        const current = totpStates[profileId];
        if (!current?.code) return;
        const remaining = Math.ceil((current.expiresAt - Date.now()) / 1000);
        if (remaining <= 0) {
            current.code = '';
            current.remainingSeconds = 0;
            stopTotpTimer(profileId);
            return;
        }
        current.remainingSeconds = remaining;
    }, 500));
    setTimeout(() => {
        if (totpStates[profileId]) totpStates[profileId].feedback = '';
    }, 2600);
}

const profiles = computed(() => profileStore.filteredProfiles);
const viewMode = computed(() => (profileStore.viewMode === 'grid' ? 'grid' : 'list'));

const rowHeight = 52;
const tableViewport = ref(null);
const viewportHeight = ref(0);
const scrollOffset = ref(0);
const viewportRows = computed(() => Math.ceil(viewportHeight.value / rowHeight));
const virtualTable = computed(() => profiles.value.length >= 100);
const firstRow = computed(() => virtualTable.value ? Math.max(0, Math.min(profiles.value.length, Math.floor((scrollOffset.value - 36) / rowHeight) - 6)) : 0);
const lastRow = computed(() => virtualTable.value ? Math.min(profiles.value.length, firstRow.value + viewportRows.value + 14) : profiles.value.length);
const visibleRows = computed(() => profiles.value.slice(firstRow.value, lastRow.value));

watch(tableViewport, (viewport, previous, onCleanup) => {
    scrollOffset.value = 0;
    if (!viewport) return;
    viewportHeight.value = viewport.clientHeight;
    const observer = new ResizeObserver(() => { viewportHeight.value = viewport.clientHeight; });
    observer.observe(viewport);
    onCleanup(() => observer.disconnect());
}, { flush: 'post' });

watch(() => [profileStore.searchText, profileStore.selectedTag, profileStore.statusFilter, profileStore.sortMode], () => {
    if (tableViewport.value) tableViewport.value.scrollTop = 0;
    scrollOffset.value = 0;
});

const menuProfile = ref(null);
const menuPosition = ref({ top: 0, left: 0 });
const kernelLabel = ref('Core');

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

function handleEmptyCreate() {
    if (!requireLogin()) return;
    const limit = cloudAuthStore.maxProfiles || 0;
    if (limit && profileStore.profiles.length >= limit) {
        uiStore.showConfirm(translate('cloudProfileLimit'), () => uiStore.openCloudAccount(), '', {
            okText: translate('cloudOpenAccount'),
            cancelText: translate('cancel')
        });
        return;
    }
    uiStore.openAddModal();
}

function toggleSelectAll() {
    profileStore.toggleSelectAllFiltered();
}

function avatarLetter(profile) {
    return String(profile.name || 'G').trim().charAt(0).toUpperCase() || 'G';
}

function shortId(profileId) {
    return String(profileId || '').slice(0, 8);
}

function notesSummary(profile) {
    return String(profile.notes || '').replace(/\s+/g, ' ').trim();
}

function formatKernelLabel(snapshot) {
    if (!snapshot) return '';
    if (snapshot.engine === 'fingerprint-chromium') {
        return snapshot.major ? `FP Core ${snapshot.major}` : 'FP Core';
    }
    return snapshot.major ? `Core ${snapshot.major}` : 'Core';
}

function applyKernelLabel(snapshot) {
    const label = formatKernelLabel(snapshot);
    if (label) kernelLabel.value = label;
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
    if (!raw) return { proto: '', host: '', direct: false, unset: true };
    const lower = raw.toLowerCase();
    if (lower === 'direct' || lower === 'direct://') return { proto: '', host: '', direct: true, unset: false };
    const separatorIndex = raw.indexOf('://');
    const proto = separatorIndex >= 0 ? raw.slice(0, separatorIndex).toUpperCase() : 'PROXY';
    const rest = separatorIndex >= 0 ? raw.slice(separatorIndex + 3) : raw;
    const withoutAuth = rest.includes('@') ? rest.slice(rest.lastIndexOf('@') + 1) : rest;
    const host = withoutAuth.split('/')[0].split('?')[0];
    return { proto, host, direct: false, unset: false };
}

function proxyView(profile) {
    const parsed = parseProxy(profile);
    if (parsed.direct) {
        return {
            direct: true,
            proto: translate('proxyDirectTag'),
            host: translate('proxyDirect'),
            matched: false,
            latencyState: 'unmatched',
            latencyText: '',
            title: translate('proxyDirect')
        };
    }
    if (parsed.unset) {
        return {
            direct: false,
            proto: translate('proxyUnsetTag'),
            host: translate('proxyUnset'),
            matched: false,
            latencyState: 'unmatched',
            latencyText: '',
            title: translate('proxyUnset')
        };
    }
    const remark = String(profile.preProxyRemark || '').trim();
    const host = remark || parsed.host || '—';
    const node = matchProxyNodeForProfile(profile, proxyStore.settings.preProxies || []);
    if (!node) {
        return {
            direct: false,
            proto: parsed.proto,
            host,
            matched: false,
            latencyState: 'unmatched',
            latencyText: '',
            title: `${parsed.proto} ${parsed.host}`
        };
    }
    const state = resolveProxyLatencyState(node);
    const latencyText = formatProxyLatency(node, state);
    const nodeRemark = String(node.remark || '').trim() || host;
    return {
        direct: false,
        proto: parsed.proto,
        host: nodeRemark,
        matched: true,
        latencyState: state,
        latencyText,
        title: `${translate('listUxProxyMatchedTitle').replace('{remark}', nodeRemark)} · ${parsed.proto} ${parsed.host}`
    };
}

function failureOf(profile) {
    return profileStore.launchFailureOf(profile.id);
}

function runningStatusTitle(profile) {
    const slot = profileStore.windowSlotOf(profile.id);
    return slot ? translate('windowGridBadgeTitle').replace('{index}', String(slot)) : translate('bringToFront');
}

function badgeAriaLabel(profile) {
    const slot = profileStore.windowSlotOf(profile.id);
    return translate('windowGridBadgeAria').replace('{index}', String(slot));
}

function bringToFrontLabel(profile) {
    const slot = profileStore.windowSlotOf(profile.id);
    return slot ? translate('windowGridFocusAction').replace('{index}', String(slot)) : translate('bringToFront');
}

function requireLogin() {
    if (cloudAuthStore.isLoggedIn) return true;
    uiStore.openCloudAccount();
    return false;
}

async function handleOpen(profile, allowIpDrift = false) {
    if (!requireLogin()) return;
    const result = await profileStore.launchProfile(profile, { allowIpDrift });
    if (result.success) return;
    uiStore.openSingleLaunchFailure(profile, {
        rawMessage: result.message,
        diagnostic: result.diagnostic || null
    });
}

async function handleClose(profile) {
    closeMenu();
    try {
        await profileStore.stopProfile(profile);
    } catch (error) {
        uiStore.showAlert(error.message || String(error));
    }
}

async function handleBringToFront(profile) {
    if (!requireLogin()) return;
    await handleFocusProfileWindow(profile, false);
}

async function handleFocusProfileWindow(profile, center = false) {
    closeMenu();
    if (!requireLogin()) return;
    const result = await profileStore.focusProfileWindow(profile, { center });
    if (result?.success === false) {
        if (result?.error === 'profile-not-running') {
            const launchResult = await profileStore.launchProfile(profile);
            if (launchResult.success) return;
            uiStore.openSingleLaunchFailure(profile, {
                rawMessage: launchResult.message,
                diagnostic: launchResult.diagnostic || null
            });
            return;
        }
        uiStore.showAlert({
            message: translate('windowGridFocusFailed').replace('{reason}', result?.error || ''),
            kind: 'error'
        });
    }
}

function handleOpenRecentFailure(profile) {
    profileStore.openRecentLaunchFailure(profile);
}

function handleEdit(profile) {
    uiStore.openEditModal(profile.id);
}

function resolveAnchorRect(trigger) {
    if (!trigger) return null;
    if (typeof trigger.getBoundingClientRect === 'function') return trigger.getBoundingClientRect();
    if (trigger.currentTarget && typeof trigger.currentTarget.getBoundingClientRect === 'function') {
        return trigger.currentTarget.getBoundingClientRect();
    }
    if (typeof trigger.right === 'number' || typeof trigger.bottom === 'number') return trigger;
    return null;
}

function openMenu(trigger, profile) {
    const rect = resolveAnchorRect(trigger);
    if (!rect) return;
    const menuWidth = 188;
    const menuHeight = (hasChangeIpUrl(profile) ? 380 : 344) + 84;
    const margin = 12;
    const anchorRight = Number(rect.right) || margin + menuWidth;
    const anchorBottom = Number(rect.bottom) || margin;
    const maxLeft = window.innerWidth - menuWidth - margin;
    const preferredLeft = anchorRight - menuWidth + 12;
    const left = Math.max(margin, Math.min(preferredLeft, maxLeft));
    const preferredTop = anchorBottom + 6;
    const maxTop = window.innerHeight - menuHeight - margin;
    const top = Math.max(margin, Math.min(preferredTop, maxTop));
    menuPosition.value = { top, left };
    menuProfile.value = profile;
}

function handleCardMenu(rect, profile) {
    openMenu(rect, profile);
}

function closeMenu() {
    menuProfile.value = null;
}

function handleImportCookies(profile) {
    closeMenu();
    uiStore.openCookieImportModal(profile);
}

function handleFingerprintCheck(profile) {
    closeMenu();
    uiStore.openFingerprintCheckModal(profile);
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

function hasChangeIpUrl(profile) {
    return Boolean(String(profile?.changeIpUrl || '').trim());
}

function describeIpRefreshFailure(result) {
    const code = String(result?.reasonCode || '');
    const keyMap = {
        invalid_url: 'ipRefreshReasonInvalidUrl',
        invalid_protocol: 'ipRefreshReasonInvalidUrl',
        missing_hostname: 'ipRefreshReasonInvalidUrl',
        url_too_long: 'ipRefreshReasonTooLong',
        blocked_address: 'ipRefreshReasonBlocked',
        dns_failed: 'ipRefreshReasonDns',
        timeout: 'ipRefreshReasonTimeout',
        http_status: 'ipRefreshReasonHttpStatus',
        redirect_blocked: 'ipRefreshReasonRedirect',
        network_error: 'ipRefreshReasonNetwork',
        fetch_unavailable: 'ipRefreshReasonNetwork'
    };
    const key = keyMap[code] || 'ipRefreshReasonUnknown';
    if (key === 'ipRefreshReasonHttpStatus') {
        return translateWithParams(key, { status: Number(result?.status) || 0 });
    }
    return translate(key);
}

async function handleRefreshProxyIp(profile) {
    closeMenu();
    const changeIpUrl = String(profile?.changeIpUrl || '').trim();
    if (!changeIpUrl) {
        uiStore.showAlert({ kind: 'error', message: translate('ipRefreshUrlRequired') });
        return;
    }
    try {
        const result = await profileService.refreshProxyIp(changeIpUrl);
        if (result?.ok) {
            uiStore.showAlert({
                kind: 'success',
                message: translateWithParams('ipRefreshSuccess', {
                    status: Number(result.status) || 0,
                    host: result.host || ''
                })
            });
            return;
        }
        uiStore.showAlert({
            kind: 'error',
            message: translateWithParams('ipRefreshFailed', {
                reason: describeIpRefreshFailure(result)
            })
        });
    } catch {
        uiStore.showAlert({
            kind: 'error',
            message: translateWithParams('ipRefreshFailed', {
                reason: translate('ipRefreshReasonUnknown')
            })
        });
    }
}

function handleDelete(profile) {
    closeMenu();
    uiStore.showConfirm(translate('confirmDel'), async () => {
        try {
            const result = await profileStore.deleteProfile(profile.id);
            await uiStore.refreshRecycleBinCount();
            if (result && result.success === false) {
                const message = result.code === 'PROFILE_RUNNING'
                    ? translate('recycleBinProfileRunning')
                    : translateWithParams('recycleBinOperationFailed', { message: result.message || result.code || '' });
                uiStore.showAlert({ kind: 'error', message });
                return;
            }
            const retentionDays = Number(result?.entry?.retentionDays) || 30;
            uiStore.showAlert({
                kind: 'success',
                message: translateWithParams('recycleBinMovedNotice', { days: retentionDays })
            });
        } catch (error) {
            uiStore.showAlert({
                kind: 'error',
                message: translateWithParams('recycleBinOperationFailed', { message: error?.message || String(error || '') })
            });
        }
    });
}

function handleGlobalPointerDown(event) {
    if (event.target?.closest?.('.context-menu')) return;
    closeMenu();
}

function handleGlobalKeyDown(event) {
    if (event.key === 'Escape') closeMenu();
}

onMounted(async () => {
    profileStore.loadProfiles();
    accountVaultStore.loadSummaries();
    document.addEventListener('pointerdown', handleGlobalPointerDown);
    document.addEventListener('keydown', handleGlobalKeyDown);
    const appInfo = await window.electronAPI?.invoke?.('get-app-info').catch(() => null);
    applyKernelLabel(appInfo?.kernelSnapshot || appInfo?.kernelVersion);
});

watch(() => settingsStore.kernelStatus?.activeKernel, (activeKernel) => {
    if (!activeKernel) return;
    applyKernelLabel(activeKernel);
});

onUnmounted(() => {
    document.removeEventListener('pointerdown', handleGlobalPointerDown);
    document.removeEventListener('keydown', handleGlobalKeyDown);
    totpTimers.forEach(timer => clearInterval(timer));
    totpTimers.clear();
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
    border-top: 1px solid #EEF1F6;
    animation: profileSurfaceFadeIn 150ms var(--ease-smooth) both;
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

.empty-create {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    margin-top: 10px;
    padding: 0 16px;
    font-size: 12px;
    font-weight: 600;
}

.table-card {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
    background: var(--card-bg);
    border: none;
    border-radius: 0;
    box-shadow: none;
    border-top: 1px solid #EEF1F6;
    animation: profileSurfaceFadeIn 150ms var(--ease-smooth) both;
}

.table-scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
}

.profile-table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
}

col.col-select {
    width: 32px;
}

col.col-profile {
    width: 166px;
}

col.col-status {
    width: 104px;
}

col.col-proxy {
    width: 132px;
}

col.col-tags {
    width: 84px;
}

col.col-cookie {
    width: 82px;
}

col.col-actions {
    width: 150px;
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

.profile-table tbody tr:not([aria-hidden="true"]) {
    transition: background-color 0.14s ease;
}

.profile-table tbody tr:not([aria-hidden="true"]):hover {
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
    color: var(--text-primary);
    background: #F3F5F8;
    border: 1px solid var(--border);
    border-radius: 7px;
}

.profile-avatar.accent {
    color: var(--accent);
    background: var(--accent-soft);
    border-color: var(--accent-border);
}

.profile-name-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1 1 auto;
}

.profile-name-line {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.profile-name {
    font-size: 12.5px;
    font-weight: 600;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    min-width: 0;
}

.kernel-chip {
    flex: 0 0 auto;
    padding: 0 5px;
    height: 16px;
    display: inline-flex;
    align-items: center;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 9.5px;
    font-weight: 600;
    color: #475467;
    background: #F3F5F8;
    border: 1px solid var(--border);
    border-radius: 4px;
    white-space: nowrap;
}

.profile-sub-line {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    font-size: 10.5px;
    color: var(--text-muted);
}

.profile-id {
    flex: 0 0 auto;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 10.5px;
    color: var(--text-muted);
    white-space: nowrap;
}

.profile-notes-summary {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--text-muted);
}

.account-vault-row-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex: 0 1 auto;
    min-width: 0;
    height: 18px;
    padding: 0 5px;
    font-size: 10px;
    color: var(--text-secondary);
    background: var(--accent-soft);
    border: 1px solid var(--accent-border);
    border-radius: 4px;
    overflow: hidden;
}

.account-vault-row-platform {
    flex: 0 0 auto;
    font-weight: 600;
    color: var(--text-primary);
}

.account-vault-row-username {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.account-vault-row-tag {
    flex: 0 0 auto;
    color: var(--accent);
}

.account-vault-row-copy {
    flex: 0 0 auto;
    height: 18px;
    padding: 0 5px;
    font-size: 10px;
    color: var(--accent);
    background: var(--card-bg);
    border: 1px solid var(--accent-border);
    border-radius: 4px;
    white-space: nowrap;
}

.account-vault-row-feedback {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--accent);
}

.status-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    padding: 0 6px;
    font-size: 10.5px;
    font-weight: 500;
    border: 1px solid var(--border);
    border-radius: 999px;
    white-space: nowrap;
    max-width: 100%;
}

button.status-chip {
    cursor: pointer;
}

.status-chip.idle {
    color: #4E5969;
    background: #F3F5F8;
    border-color: #E5E8EF;
}

.status-chip.running {
    color: #067647;
    background: #ECFDF3;
    border-color: #ABEFC6;
}

.status-chip.launching {
    color: #A15C00;
    background: #FFF7E8;
    border-color: #FFE0B2;
}

.status-chip.failed {
    color: var(--danger);
    background: var(--danger-soft);
    border-color: #FECDCA;
}

.window-slot-badge {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 9.5px;
    font-weight: 700;
    padding: 0 5px;
    height: 18px;
    display: inline-flex;
    align-items: center;
    color: #067647;
    background: #FFFFFF;
    border: 1px solid #ABEFC6;
    border-radius: 999px;
}

.window-badge-button {
    cursor: pointer;
    transition: background-color 0.16s var(--ease-smooth), border-color 0.16s var(--ease-smooth), transform 0.14s var(--ease-smooth);
}

.window-badge-button:hover {
    background: #ECFDF3;
    border-color: #12B76A;
}

.window-badge-button:active {
    transform: scale(0.94);
}

.status-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: #86909C;
    flex: 0 0 5px;
}

.status-chip.running .status-dot {
    width: 6px;
    height: 6px;
    flex: 0 0 6px;
    background: #12B76A;
    animation: status-dot-pulse 2s ease-in-out infinite;
}

.status-chip.failed .status-dot {
    background: var(--danger);
}

@keyframes status-dot-pulse {
    0%, 100% {
        opacity: 1;
        transform: scale(1);
    }
    50% {
        opacity: 0.5;
        transform: scale(0.82);
    }
}

.status-cell {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    overflow: hidden;
}

.status-cell .status-chip {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.retry-link {
    flex: 0 0 auto;
    height: 20px;
    padding: 0 5px;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--accent);
    background: transparent;
    border: 1px solid var(--accent-border);
    border-radius: 4px;
    white-space: nowrap;
}

.retry-link:hover:not(:disabled) {
    background: var(--accent-soft);
}

.failure-stack {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    min-width: 0;
}

.failure-stack .status-chip {
    height: 18px;
    padding: 0 5px;
    font-size: 10px;
}

.failure-stack .retry-link {
    height: 16px;
    padding: 0 4px;
    font-size: 10px;
}

.cookie-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    padding: 0 6px;
    font-size: 10.5px;
    border: 1px solid var(--border);
    border-radius: 5px;
    white-space: nowrap;
    overflow: hidden;
    max-width: 100%;
}

.cookie-chip.ready {
    color: var(--text-primary);
    background: #F8FAFC;
    border-color: #DCE3EE;
}

.cookie-check {
    flex: 0 0 auto;
    color: var(--accent);
}

.cookie-count {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-weight: 500;
    white-space: nowrap;
}

.cookie-chip.empty {
    color: #86909C;
    background: #F3F5F8;
    border-color: #E5E8EF;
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
    font-weight: 500;
    color: #475467;
    background: #F3F5F8;
    border: 1px solid var(--border);
    border-radius: 5px;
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
    gap: 5px;
    min-width: 0;
}

.proxy-proto {
    flex: 0 0 auto;
    padding: 1px 5px;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 9.5px;
    font-weight: 600;
    color: var(--text-secondary);
    background: var(--tag-bg);
    border: 1px solid var(--tag-border);
    border-radius: 3px;
}

.proxy-host {
    flex: 1 1 auto;
    min-width: 0;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.latency-chip {
    flex: 0 0 auto;
    padding: 1px 5px;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 9.5px;
    font-weight: 600;
    border: 1px solid var(--border);
    border-radius: 999px;
    white-space: nowrap;
}

.latency-chip.ok {
    color: #067647;
    background: #ECFDF3;
    border-color: #ABEFC6;
}

.latency-chip.failed {
    color: var(--danger);
    background: var(--danger-soft);
    border-color: #FECDCA;
}

.latency-chip.untested {
    color: #4E5969;
    background: #F3F5F8;
    border-color: #E5E8EF;
}

.cell-actions {
    text-align: right;
    padding-right: 10px !important;
}

.row-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 3px;
}

.row-button {
    height: 26px;
    padding: 0 5px;
    font-size: 11px;
    flex: 0 0 auto;
    white-space: nowrap;
}

.row-button.primary {
    min-width: 54px;
    max-width: 68px;
    overflow: hidden;
    text-overflow: ellipsis;
}

.row-button.outline {
    min-width: 30px;
}

.icon-action {
    width: 24px;
    height: 26px;
    padding: 0;
    flex: 0 0 24px;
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

.footer-value {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    color: var(--text-secondary);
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

.card-grid > * {
    content-visibility: auto;
    contain-intrinsic-block-size: auto 210px;
}

.card-grid {
    flex: 1 1 auto;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(296px, 1fr));
    grid-auto-rows: min-content;
    gap: 12px;
    padding: 14px 20px 18px;
    border-top: 1px solid #EEF1F6;
    overflow-y: auto;
    align-content: start;
    animation: profileSurfaceFadeIn 150ms var(--ease-smooth) both;
}

@keyframes profileSurfaceFadeIn {
    from {
        opacity: 0;
    }

    to {
        opacity: 1;
    }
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
    animation: contextMenuPopIn 140ms var(--ease-smooth) both;
}

@keyframes contextMenuPopIn {
    from {
        opacity: 0;
        transform: translateY(-4px) scale(0.97);
    }

    to {
        opacity: 1;
        transform: translateY(0) scale(1);
    }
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

@media (max-width: 1180px) {
    .profile-table col.col-tags,
    .profile-table th.col-tags,
    .profile-table td.col-tags {
        display: none;
    }
}

@media (max-width: 1080px) {
    .profile-notes-summary {
        display: none;
    }
}

@media (max-width: 980px) {
    .profile-table col.col-cookie,
    .profile-table th.col-cookie,
    .profile-table td.col-cookie {
        display: none;
    }
}
</style>
