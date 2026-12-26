<template>
    <div class="account-vault-fields">
        <div class="account-vault-grid two-cols">
            <div class="account-vault-field">
                <label class="account-vault-label">{{ $t('accountVaultPlatform') }}</label>
                <select v-model="form.platform">
                    <option v-for="option in platformOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                </select>
            </div>
            <div class="account-vault-field">
                <label class="account-vault-label">{{ $t('accountVaultUsername') }}</label>
                <div class="account-vault-input-row">
                    <input v-model="form.username" type="text" spellcheck="false" autocomplete="off" :placeholder="$t('accountVaultUsernamePlaceholder')">
                    <button type="button" class="outline account-vault-mini-button" :disabled="!form.username" @click="copyValue(form.username, 'accountVaultUsername')">{{ $t('accountVaultCopy') }}</button>
                </div>
            </div>
        </div>

        <div class="account-vault-field">
            <label class="account-vault-label">{{ $t('accountVaultPassword') }}</label>
            <div class="account-vault-input-row">
                <input v-model="form.password" :type="showPassword ? 'text' : 'password'" spellcheck="false" autocomplete="off" :placeholder="$t('accountVaultPasswordPlaceholder')">
                <button type="button" class="outline account-vault-mini-button" @click="showPassword = !showPassword">{{ showPassword ? $t('accountVaultHidePassword') : $t('accountVaultShowPassword') }}</button>
                <button type="button" class="outline account-vault-mini-button" :disabled="!form.password" @click="copyValue(form.password, 'accountVaultPassword')">{{ $t('accountVaultCopy') }}</button>
            </div>
        </div>

        <div class="account-vault-field">
            <label class="account-vault-label">{{ $t('accountVaultTotpSecret') }}</label>
            <input v-model="form.totpSecret" type="text" spellcheck="false" autocomplete="off" :placeholder="$t('accountVaultTotpPlaceholder')">
            <p v-if="totpError" class="account-vault-error">{{ totpError }}</p>
            <p v-else-if="!totpPreview" class="account-vault-hint">{{ $t('accountVaultPreviewHint') }}</p>
            <div v-if="totpPreview" class="account-vault-totp-card" data-role="account-vault-totp-preview">
                <div class="account-vault-totp-top">
                    <div class="account-vault-totp-code-line">
                        <span class="account-vault-totp-label">{{ $t('accountVaultTotpCode') }}</span>
                        <span class="account-vault-totp-code" data-role="account-vault-totp-code">{{ totpPreview.code }}</span>
                    </div>
                    <button type="button" class="outline account-vault-mini-button" @click="copyValue(totpPreview.code, 'accountVaultTotpCode')">{{ $t('accountVaultCopyCode') }}</button>
                </div>
                <div class="account-vault-totp-meta">
                    <span>{{ countdownText }}</span>
                    <span v-if="totpPreview.issuer">{{ $t('accountVaultTotpIssuer') }}: {{ totpPreview.issuer }}</span>
                    <span v-if="totpPreview.account">{{ $t('accountVaultTotpAccount') }}: {{ totpPreview.account }}</span>
                </div>
                <div class="account-vault-totp-bar">
                    <div class="account-vault-totp-bar-fill" :style="{ width: countdownPercent + '%' }"></div>
                </div>
            </div>
        </div>

        <div class="account-vault-field">
            <label class="account-vault-label">{{ $t('accountVaultNote') }}</label>
            <textarea v-model="form.note" rows="2" class="compact-textarea" spellcheck="false" autocomplete="off" :placeholder="$t('accountVaultNotePlaceholder')"></textarea>
        </div>

        <div v-if="copyFeedback" class="account-vault-copy-feedback" role="status">{{ copyFeedback }}</div>
    </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useAccountVaultStore } from '../store/useAccountVaultStore';

const props = defineProps({
    form: { type: Object, required: true }
});

const accountVaultStore = useAccountVaultStore();
const translate = (key) => (window.t ? window.t(key) : key);

const showPassword = ref(false);
const totpPreview = ref(null);
const totpError = ref('');
const copyFeedback = ref('');
let parseDebounceTimer = null;
let countdownTimer = null;
let copyFeedbackTimer = null;
let parseSequence = 0;

const platformOptions = computed(() => [
    { value: 'Facebook', label: 'Facebook' },
    { value: 'Amazon', label: 'Amazon' },
    { value: 'TikTok', label: 'TikTok' },
    { value: 'Google', label: 'Google' },
    { value: 'Shopee', label: 'Shopee' },
    { value: 'PayPal', label: 'PayPal' },
    { value: 'Custom', label: translate('accountVaultPlatformCustom') }
]);

const countdownText = computed(() => {
    const seconds = Math.max(0, Number(totpPreview.value?.remainingSeconds) || 0);
    return String(translate('accountVaultTotpCountdown')).replace('{seconds}', String(seconds));
});

const countdownPercent = computed(() => {
    const period = Math.max(1, Number(totpPreview.value?.period) || 30);
    const remaining = Math.max(0, Number(totpPreview.value?.remainingSeconds) || 0);
    return Math.max(0, Math.min(100, Math.round((remaining / period) * 100)));
});

function stopCountdownTimer() {
    if (countdownTimer !== null) {
        clearInterval(countdownTimer);
        countdownTimer = null;
    }
}

function startCountdownTimer() {
    stopCountdownTimer();
    countdownTimer = setInterval(() => {
        if (!totpPreview.value) return;
        const remaining = Math.max(0, Math.ceil((totpPreview.value.expiresAt - Date.now()) / 1000));
        if (remaining <= 0) {
            refreshTotpPreview(true);
            return;
        }
        totpPreview.value = { ...totpPreview.value, remainingSeconds: remaining };
    }, 500);
}

async function refreshTotpPreview() {
    const rawValue = String(props.form.totpSecret || '').trim();
    const sequence = ++parseSequence;
    if (!rawValue) {
        totpPreview.value = null;
        totpError.value = '';
        stopCountdownTimer();
        return;
    }
    const isOtpAuthUri = rawValue.toLowerCase().startsWith('otpauth://');
    const parsePayload = isOtpAuthUri
        ? rawValue
        : {
            raw: rawValue,
            digits: props.form.totpDigits,
            period: props.form.totpPeriod,
            algorithm: props.form.totpAlgorithm
        };
    const result = await accountVaultStore.parseTotp(parsePayload);
    if (sequence !== parseSequence) return;
    if (!result || result.success === false) {
        totpPreview.value = null;
        totpError.value = translate('accountVaultTotpInvalid');
        stopCountdownTimer();
        return;
    }
    const code = String(result.totp?.code || '');
    if (!code) {
        totpPreview.value = null;
        totpError.value = translate('accountVaultTotpInvalid');
        stopCountdownTimer();
        return;
    }
    const remainingSeconds = Math.max(1, Number(result.totp?.remainingSeconds) || 30);
    const period = Math.max(1, Number(result.totp?.period) || 30);
    const digits = Number(result.totp?.digits) || 6;
    totpError.value = '';
    totpPreview.value = {
        code,
        digits,
        period,
        remainingSeconds,
        expiresAt: Date.now() + remainingSeconds * 1000,
        issuer: String(result.parsed?.issuer || ''),
        account: String(result.parsed?.account || '')
    };
    if (isOtpAuthUri) {
        props.form.totpDigits = digits;
        props.form.totpPeriod = period;
        props.form.totpAlgorithm = String(result.parsed?.algorithm || props.form.totpAlgorithm || 'SHA1');
        if (totpPreview.value.issuer) props.form.totpIssuer = totpPreview.value.issuer;
    }
    if (!String(props.form.username || '').trim() && totpPreview.value.account) {
        props.form.username = totpPreview.value.account;
    }
    startCountdownTimer();
}

function scheduleTotpRefresh() {
    if (parseDebounceTimer !== null) clearTimeout(parseDebounceTimer);
    parseDebounceTimer = setTimeout(() => {
        parseDebounceTimer = null;
        refreshTotpPreview();
    }, 220);
}

async function copyValue(value, labelKey) {
    const text = String(value || '');
    if (!text) return;
    try {
        await navigator.clipboard.writeText(text);
        copyFeedback.value = `${translate('accountVaultCopied')} ${translate(labelKey)}`;
    } catch {
        copyFeedback.value = translate('accountVaultCopyFailed');
    }
    if (copyFeedbackTimer !== null) clearTimeout(copyFeedbackTimer);
    copyFeedbackTimer = setTimeout(() => {
        copyFeedback.value = '';
        copyFeedbackTimer = null;
    }, 2200);
}

watch(() => props.form.totpSecret, scheduleTotpRefresh);

watch(() => [props.form.totpDigits, props.form.totpPeriod, props.form.totpAlgorithm], () => {
    if (String(props.form.totpSecret || '').trim()) scheduleTotpRefresh();
});

onMounted(() => {
    if (String(props.form.totpSecret || '').trim()) refreshTotpPreview();
});

onUnmounted(() => {
    if (parseDebounceTimer !== null) clearTimeout(parseDebounceTimer);
    if (copyFeedbackTimer !== null) clearTimeout(copyFeedbackTimer);
    stopCountdownTimer();
});
</script>

<style scoped>
.account-vault-fields {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.account-vault-grid {
    display: grid;
    gap: 10px;
}

.account-vault-grid.two-cols {
    grid-template-columns: repeat(2, minmax(0, 1fr));
}

.account-vault-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
}

.account-vault-label {
    font-size: 12px;
    font-weight: 500;
    color: var(--text-secondary);
}

.account-vault-input-row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.account-vault-input-row input {
    flex: 1 1 auto;
    min-width: 0;
}

.account-vault-mini-button {
    flex: 0 0 auto;
    height: 30px;
    padding: 0 9px;
    font-size: 11px;
    white-space: nowrap;
}

.account-vault-hint {
    margin: 0;
    font-size: 11px;
    color: var(--text-muted);
}

.account-vault-error {
    margin: 0;
    font-size: 11px;
    color: var(--danger);
}

.account-vault-totp-card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px;
    background: var(--accent-soft);
    border: 1px solid var(--accent-border);
    border-radius: 8px;
}

.account-vault-totp-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.account-vault-totp-code-line {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
}

.account-vault-totp-label {
    font-size: 11px;
    color: var(--text-secondary);
}

.account-vault-totp-code {
    font-size: 20px;
    font-weight: 700;
    letter-spacing: 2px;
    font-variant-numeric: tabular-nums;
    color: var(--text-primary);
}

.account-vault-totp-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    font-size: 11px;
    color: var(--text-secondary);
}

.account-vault-totp-bar {
    height: 4px;
    overflow: hidden;
    background: var(--border);
    border-radius: 999px;
}

.account-vault-totp-bar-fill {
    height: 100%;
    background: var(--accent);
    border-radius: 999px;
    transition: width 0.3s linear;
}

.account-vault-copy-feedback {
    font-size: 11px;
    color: var(--accent);
}

@media (max-width: 560px) {
    .account-vault-grid.two-cols {
        grid-template-columns: 1fr;
    }
}
</style>
