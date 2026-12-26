<template>
    <div v-show="uiStore.accountVaultModalVisible" class="modal-overlay" @mousedown.self="uiStore.closeAccountVaultModal">
        <div class="modal-content account-vault-modal">
            <div class="modal-header">
                <div class="account-vault-heading">
                    <span>{{ $t('accountVaultTitle') }}</span>
                    <span v-if="targetProfileName" class="account-vault-target">{{ targetProfileName }}</span>
                </div>
                <button type="button" class="account-vault-close" :aria-label="$t('cancel')" @click="uiStore.closeAccountVaultModal">✕</button>
            </div>

            <div class="modal-body">
                <p class="account-vault-hint">{{ $t('accountVaultCollapsedHint') }}</p>
                <PlatformAccountFields :form="accountForm" />
                <div v-if="notice.text" class="account-vault-notice" :class="notice.kind" role="status">{{ notice.text }}</div>
            </div>

            <div class="modal-footer account-vault-footer">
                <button type="button" class="outline danger" :disabled="saving" data-action="account-vault-delete" @click="handleDelete">{{ $t('accountVaultClearDelete') }}</button>
                <span class="account-vault-footer-spacer"></span>
                <button type="button" class="outline" @click="uiStore.closeAccountVaultModal">{{ $t('cancel') }}</button>
                <button type="button" class="primary" :disabled="saving" data-action="account-vault-save" @click="handleSave">{{ saving ? '...' : $t('accountVaultSave') }}</button>
            </div>
        </div>
    </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import PlatformAccountFields from './PlatformAccountFields.vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';
import { useAccountVaultStore } from '../store/useAccountVaultStore';

const uiStore = useUIStore();
const profileStore = useProfileStore();
const accountVaultStore = useAccountVaultStore();
const translate = (key) => (window.t ? window.t(key) : key);

const saving = ref(false);
const notice = ref({ kind: '', text: '' });

const accountForm = reactive({
    platform: 'Custom',
    username: '',
    password: '',
    totpSecret: '',
    totpDigits: 6,
    totpPeriod: 30,
    totpAlgorithm: 'SHA1',
    totpIssuer: '',
    note: ''
});

const targetProfile = computed(() => profileStore.profiles.find(profile => profile.id === uiStore.accountVaultTargetProfileId) || null);
const targetProfileName = computed(() => String(targetProfile.value?.name || ''));

function resetForm() {
    Object.assign(accountForm, {
        platform: 'Custom',
        username: '',
        password: '',
        totpSecret: '',
        totpDigits: 6,
        totpPeriod: 30,
        totpAlgorithm: 'SHA1',
        totpIssuer: '',
        note: ''
    });
}

function fillForm(details) {
    if (!details) {
        resetForm();
        return;
    }
    Object.assign(accountForm, {
        platform: details.platform || 'Custom',
        username: details.username || '',
        password: details.password || '',
        totpSecret: details.totpSecret || '',
        totpDigits: Number(details.totpDigits) || 6,
        totpPeriod: Number(details.totpPeriod) || 30,
        totpAlgorithm: details.totpAlgorithm || 'SHA1',
        totpIssuer: details.totpIssuer || '',
        note: details.note || ''
    });
}

function showNotice(kind, text) {
    notice.value = { kind, text };
}

async function loadTargetAccount() {
    resetForm();
    showNotice('', '');
    saving.value = false;
    const profileId = String(uiStore.accountVaultTargetProfileId || '').trim();
    if (!profileId) return;
    await accountVaultStore.loadSummaries(true);
    try {
        const details = await accountVaultStore.loadDetails(profileId);
        fillForm(details);
    } catch {
        showNotice('error', translate('accountVaultLoadFailed'));
    }
}

watch(
    () => [uiStore.accountVaultModalVisible, uiStore.accountVaultTargetProfileId],
    ([visible, targetProfileId], [previousVisible, previousTargetProfileId]) => {
        if (visible && (!previousVisible || targetProfileId !== previousTargetProfileId)) loadTargetAccount();
        if (!visible) showNotice('', '');
    }
);

async function handleSave() {
    const profileId = String(uiStore.accountVaultTargetProfileId || '').trim();
    if (!profileId) return;
    showNotice('', '');
    const rawTotp = String(accountForm.totpSecret || '').trim();
    if (rawTotp) {
        const isOtpAuthUri = rawTotp.toLowerCase().startsWith('otpauth://');
        const parsePayload = isOtpAuthUri
            ? rawTotp
            : {
                raw: rawTotp,
                digits: accountForm.totpDigits,
                period: accountForm.totpPeriod,
                algorithm: accountForm.totpAlgorithm
            };
        const parsed = await accountVaultStore.parseTotp(parsePayload);
        if (!parsed || parsed.success === false) {
            showNotice('error', translate('accountVaultTotpInvalid'));
            return;
        }
        if (isOtpAuthUri) {
            accountForm.totpDigits = Number(parsed.parsed?.digits) || 6;
            accountForm.totpPeriod = Number(parsed.parsed?.period) || 30;
            accountForm.totpAlgorithm = String(parsed.parsed?.algorithm || 'SHA1');
            if (parsed.parsed?.issuer) accountForm.totpIssuer = String(parsed.parsed.issuer);
        }
    }
    saving.value = true;
    try {
        const result = await accountVaultStore.saveAccount(profileId, {
            platform: accountForm.platform,
            username: accountForm.username,
            password: accountForm.password,
            totpSecret: rawTotp,
            totpDigits: accountForm.totpDigits,
            totpPeriod: accountForm.totpPeriod,
            totpAlgorithm: accountForm.totpAlgorithm,
            totpIssuer: accountForm.totpIssuer,
            note: accountForm.note
        });
        showNotice('success', translate(result?.deleted ? 'accountVaultDeleted' : 'accountVaultSaved'));
    } catch (error) {
        showNotice('error', String(translate('accountVaultSaveFailed')).replace('{message}', error?.message || String(error)));
    } finally {
        saving.value = false;
    }
}

async function handleDelete() {
    const profileId = String(uiStore.accountVaultTargetProfileId || '').trim();
    if (!profileId) return;
    showNotice('', '');
    saving.value = true;
    try {
        await accountVaultStore.deleteAccount(profileId);
        resetForm();
        showNotice('success', translate('accountVaultDeleted'));
    } catch (error) {
        showNotice('error', String(translate('accountVaultDeleteFailed')).replace('{message}', error?.message || String(error)));
    } finally {
        saving.value = false;
    }
}
</script>

<style scoped>
.account-vault-modal {
    width: 540px;
}

.account-vault-heading {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.account-vault-target {
    padding: 2px 8px;
    font-size: 11px;
    color: var(--accent);
    background: var(--accent-soft);
    border: 1px solid var(--accent-border);
    border-radius: 999px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 240px;
}

.account-vault-close {
    width: 26px;
    height: 26px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 14px;
}

.account-vault-hint {
    margin: 0 0 10px;
    font-size: 11px;
    color: var(--text-muted);
}

.account-vault-notice {
    margin-top: 10px;
    padding: 8px 10px;
    font-size: 12px;
    border-radius: 6px;
    border: 1px solid var(--border);
    color: var(--text-secondary);
}

.account-vault-notice.success {
    color: var(--accent);
    background: var(--accent-soft);
    border-color: var(--accent-border);
}

.account-vault-notice.error {
    color: var(--danger);
    background: var(--danger-soft);
    border-color: var(--danger);
}

.account-vault-footer {
    display: flex;
    align-items: center;
    gap: 10px;
}

.account-vault-footer-spacer {
    flex: 1 1 auto;
}
</style>
