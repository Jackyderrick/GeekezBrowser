<template>
    <div class="profile-card" :class="{ selected: isSelected }">
        <div class="card-head">
            <input type="checkbox" class="card-check" :checked="isSelected" @change="profileStore.toggleSelected(profile.id)">
            <span class="card-avatar" :class="{ accent: isRunning || isSelected }">{{ avatarLetter }}</span>
            <div class="card-title">
                <span class="card-name" :title="profile.name">{{ profile.name }}</span>
                <span class="card-id" :title="`${profile.id} · Core ${kernelMajor}`">{{ profile.id }} · Core {{ kernelMajor }}</span>
            </div>
            <span v-if="isRunning" class="card-status running">{{ $t('runningStatus') }}</span>
            <span v-else-if="isLaunching" class="card-status launching">{{ $t('launchingStatus') }}</span>
            <span v-else class="card-status idle">{{ $t('statusReady') }}</span>
        </div>

        <div class="card-meta">
            <span v-if="cookieCount > 0" class="meta-chip ready">{{ $t('cookieReady') }} · <span class="meta-count">{{ cookieCount }}{{ $t('cookieUnit') }}</span></span>
            <span v-else class="meta-chip">{{ $t('cookieNone') }}</span>
            <span class="meta-chip proxy">{{ proxyChipText }}</span>
        </div>

        <div v-if="(profile.tags || []).length" class="card-tags">
            <span v-for="tag in profile.tags.slice(0, 3)" :key="tag" class="card-tag">{{ tag }}</span>
            <span v-if="profile.tags.length > 3" class="card-tag more">+{{ profile.tags.length - 3 }}</span>
        </div>
        <div v-else class="card-tags empty">{{ $t('columnTags') }} —</div>

        <div class="card-actions">
            <button v-if="isRunning" class="soft-danger card-button" @click="handleClose">{{ $t('closeAction') }}</button>
            <button v-else class="primary card-button" :disabled="isLaunching" @click="handleOpen()">{{ $t('openAction') }}</button>
            <button class="outline card-button" @click="handleEdit">{{ $t('editAction') }}</button>
            <button class="soft-danger card-button narrow" @click="handleDelete">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5" />
                </svg>
            </button>
        </div>
    </div>
</template>

<script setup>
import { computed } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { profileService } from '../services/profile.service';
import { promptCloudGuard, resolveCloudGuardError } from '../utils/cloudGuard';
import { promptIpGuard, resolveIpGuardError } from '../utils/ipGuard';

const props = defineProps({
    profile: { type: Object, required: true },
    isRunning: { type: Boolean, default: false },
    isLaunching: { type: Boolean, default: false },
    isSelected: { type: Boolean, default: false },
    kernelMajor: { type: Number, default: 150 }
});

const uiStore = useUIStore();
const profileStore = useProfileStore();
const cloudAuthStore = useCloudAuthStore();

const translate = (key) => (window.t ? window.t(key) : key);

const avatarLetter = computed(() => String(props.profile.name || 'G').trim().charAt(0).toUpperCase() || 'G');
const cookieCount = computed(() => Math.max(0, Number(props.profile.cookieCount) || 0));

const proxyParts = computed(() => {
    const raw = String(props.profile.proxyStr || '').trim();
    if (!raw) return { proto: translate('proxyDirectTag'), host: translate('proxyDirect') };
    const separatorIndex = raw.indexOf('://');
    const proto = separatorIndex >= 0 ? raw.slice(0, separatorIndex).toUpperCase() : 'PROXY';
    const rest = separatorIndex >= 0 ? raw.slice(separatorIndex + 3) : raw;
    const withoutAuth = rest.includes('@') ? rest.slice(rest.lastIndexOf('@') + 1) : rest;
    const host = withoutAuth.split('/')[0].split('?')[0];
    return { proto, host: String(props.profile.preProxyRemark || '').trim() || host || '—' };
});

const proxyProto = computed(() => proxyParts.value.proto);
const proxyHost = computed(() => proxyParts.value.host);
const isDirectProxy = computed(() => !String(props.profile.proxyStr || '').trim());
const proxyChipText = computed(() => (isDirectProxy.value ? proxyProto.value : `${proxyProto.value} ${proxyHost.value}`));

function requireLogin() {
    if (cloudAuthStore.isLoggedIn) return true;
    uiStore.openCloudAccount();
    return false;
}

async function handleOpen(allowIpDrift = false) {
    if (!requireLogin()) return;
    const result = await profileService.launch(props.profile.id, { allowIpDrift });
    if (result.success) return;
    const ipGuardResult = resolveIpGuardError(result.message);
    if (promptIpGuard(uiStore, ipGuardResult, () => handleOpen(true))) return;
    const guardResult = resolveCloudGuardError(result.message);
    if (promptCloudGuard(uiStore, guardResult)) return;
    uiStore.showAlert(result.message);
}

async function handleClose() {
    try {
        await profileService.stop(props.profile.id);
        await profileStore.loadProfiles();
    } catch (error) {
        uiStore.showAlert(error.message || String(error));
    }
}

function handleEdit() {
    uiStore.openEditModal(props.profile.id);
}

function handleDelete() {
    uiStore.showConfirm(translate('confirmDel'), async () => {
        await profileStore.deleteProfile(props.profile.id);
    });
}
</script>

<style scoped>
.profile-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
    box-shadow: var(--shadow-card);
    transition: border-color 0.16s ease, box-shadow 0.16s ease;
}

.profile-card:hover {
    border-color: var(--border-strong);
    box-shadow: 0 4px 14px rgba(24, 29, 38, 0.07);
}

.profile-card.selected {
    border-color: #B7CCFA;
    background: #FBFCFF;
}

.card-head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.card-check {
    width: 13px;
    height: 13px;
    margin: 0;
    flex: 0 0 13px;
    cursor: pointer;
}

.card-avatar {
    flex: 0 0 28px;
    width: 28px;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    font-weight: 700;
    color: var(--text-primary);
    background: #F3F5F8;
    border: 1px solid var(--border);
    border-radius: 8px;
}

.card-avatar.accent {
    color: var(--accent);
    background: var(--accent-soft);
    border-color: var(--accent-border);
}

.card-title {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1 1 auto;
}

.card-name {
    font-size: 12.5px;
    font-weight: 600;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.card-id {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 10.5px;
    color: var(--text-muted);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.card-status {
    flex: 0 0 auto;
    height: 22px;
    padding: 0 9px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 10.5px;
    font-weight: 500;
    border: 1px solid var(--border);
    border-radius: 999px;
    white-space: nowrap;
}

.card-status.idle {
    color: #4E5969;
    background: #F3F5F8;
    border-color: #E5E8EF;
}

.card-status.running {
    color: #067647;
    background: #ECFDF3;
    border-color: #ABEFC6;
}

.card-status.launching {
    color: #A15C00;
    background: #FFF7E8;
    border-color: #FFE0B2;
}

.card-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.meta-chip {
    height: 22px;
    padding: 0 8px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 10.5px;
    color: var(--text-muted);
    background: #F3F5F8;
    border: 1px solid var(--border);
    border-radius: 5px;
    white-space: nowrap;
}

.meta-chip.ready {
    color: var(--text-primary);
    background: #F8FAFC;
    border-color: #DCE3EE;
}

.meta-chip.ready .meta-count {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-weight: 500;
}

.meta-chip.proxy {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 62%;
    font-variant-numeric: tabular-nums;
}

.card-tags {
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 18px;
    overflow: hidden;
}

.card-tags.empty {
    font-size: 10.5px;
    color: #C9CDD4;
}

.card-tag {
    padding: 1px 6px;
    font-size: 10.5px;
    font-weight: 500;
    color: #475467;
    background: #F3F5F8;
    border: 1px solid var(--border);
    border-radius: 5px;
    white-space: nowrap;
}

.card-tag.more {
    color: var(--text-muted);
    background: #F3F5F8;
}

.card-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-top: 8px;
    border-top: 1px solid #F0F2F7;
}

.card-button {
    height: 26px;
    padding: 0 10px;
    font-size: 11.5px;
    flex: 1 1 auto;
}

.card-button.narrow {
    flex: 0 0 32px;
    padding: 0;
}
</style>
