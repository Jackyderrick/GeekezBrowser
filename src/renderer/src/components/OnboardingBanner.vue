<template>
    <div v-if="visible" class="onboarding-banner" data-onboarding-banner="true">
        <div class="onboarding-head">
            <div class="onboarding-title">{{ t('onboardTitle') }}</div>
            <p class="onboarding-subtitle">{{ t('onboardSubtitle') }}</p>
        </div>
        <div class="onboarding-steps">
            <div v-for="(step, index) in steps" :key="step.titleKey" class="onboarding-step">
                <span class="onboarding-step-index">{{ index + 1 }}</span>
                <div class="onboarding-step-text">
                    <div class="onboarding-step-title">{{ t(step.titleKey) }}</div>
                    <div class="onboarding-step-desc">{{ t(step.descKey) }}</div>
                </div>
            </div>
        </div>
        <div class="onboarding-actions">
            <button type="button" class="onboarding-primary" data-action="onboarding-create" @click="handleCreateFirst">
                {{ t('onboardCta') }}
            </button>
            <button type="button" class="onboarding-skip" data-action="onboarding-skip" @click="handleSkip">
                {{ t('onboardSkip') }}
            </button>
        </div>
    </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';

const STORAGE_KEY = 'geekez_onboarding_v1';

const uiStore = useUIStore();
const profileStore = useProfileStore();

const t = (key) => (window.t ? window.t(key) : key);

const onboardingState = ref('');
const steps = [
    { titleKey: 'onboardStepCreate', descKey: 'onboardStepCreateDesc' },
    { titleKey: 'onboardStepTest', descKey: 'onboardStepTestDesc' },
    { titleKey: 'onboardStepLaunch', descKey: 'onboardStepLaunchDesc' }
];

const profileCount = computed(() => (profileStore.profiles || []).length);
const visible = computed(() => profileStore.profilesLoaded === true && profileCount.value === 0 && !onboardingState.value);

function readStoredState() {
    try {
        return localStorage.getItem(STORAGE_KEY) || '';
    } catch (readError) {
        return '';
    }
}

function writeStoredState(value) {
    onboardingState.value = value;
    try {
        localStorage.setItem(STORAGE_KEY, value);
    } catch (writeError) {
        return;
    }
}

function handleCreateFirst() {
    uiStore.openAddModal();
}

function handleSkip() {
    writeStoredState('skipped');
}

onMounted(() => {
    onboardingState.value = readStoredState();
    if (profileCount.value > 0 && onboardingState.value !== 'done') writeStoredState('done');
});

watch(profileCount, (count) => {
    if (count > 0 && onboardingState.value !== 'done') writeStoredState('done');
});
</script>

<style scoped>
.onboarding-banner {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin: 0 0 14px;
    padding: 16px 18px;
    border: 1px solid #DCE7FA;
    border-radius: var(--radius-card, 12px);
    background: linear-gradient(180deg, #F7FAFF 0%, #FFFFFF 100%);
    box-shadow: var(--shadow-card, 0 4px 14px rgba(15, 23, 42, 0.06));
}

.onboarding-head {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.onboarding-title {
    font-size: 14px;
    font-weight: 700;
    color: #0F172A;
}

.onboarding-subtitle {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.5;
    color: #64748B;
}

.onboarding-steps {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
}

.onboarding-step {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    padding: 10px 11px;
    border: 1px solid #E5E8EF;
    border-radius: 9px;
    background: #FFFFFF;
}

.onboarding-step-index {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    flex-shrink: 0;
    border-radius: 6px;
    background: #EFF6FF;
    color: #2468F2;
    font-size: 11px;
    font-weight: 700;
}

.onboarding-step-text {
    min-width: 0;
}

.onboarding-step-title {
    font-size: 12px;
    font-weight: 600;
    color: #1E293B;
}

.onboarding-step-desc {
    margin-top: 2px;
    font-size: 10.5px;
    line-height: 1.45;
    color: #64748B;
}

.onboarding-actions {
    display: flex;
    align-items: center;
    gap: 10px;
}

.onboarding-primary {
    height: 34px;
    padding: 0 16px;
    border: none;
    border-radius: 8px;
    background: #2468F2;
    color: #FFFFFF;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
}

.onboarding-primary:hover {
    background: #1D56D8;
}

.onboarding-skip {
    height: 34px;
    padding: 0 12px;
    border: 1px solid #E5E8EF;
    border-radius: 8px;
    background: #FFFFFF;
    color: #64748B;
    font-size: 11.5px;
    cursor: pointer;
}

.onboarding-skip:hover {
    color: #334155;
    border-color: #CBD5E1;
}

@media (max-width: 760px) {
    .onboarding-steps {
        grid-template-columns: 1fr;
    }
}
</style>
