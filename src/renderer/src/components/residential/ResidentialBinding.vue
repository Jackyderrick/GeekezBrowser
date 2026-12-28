<script setup>
import { computed, ref, watch } from 'vue'
import BindingDialog from './BindingDialog.vue'
import { useResidential } from './useResidential.mjs'

const props = defineProps({
  invoke: { type: Function, required: true },
  profiles: { type: Array, required: true },
  locale: { type: String, default: 'zh' },
  profileId: { type: String, required: true }
})
const emit = defineEmits(['bound'])
const { view, lines, t, refresh, bind, binding, bound, onBound } = useResidential(props, emit)
const selected = ref('')
const profile = computed(() => props.profiles.find(row => row.id === props.profileId))
const line = computed(() => lines.value.find(row => row.id === selected.value))

watch(() => props.profileId, () => { selected.value = '' })
watch([selected, () => props.profileId], () => { bound.value = false })

function open() {
  if (!line.value?.canBind || !profile.value) return
  bound.value = false
  binding.value.open(selected.value)
}
</script>

<template>
  <section class="residential editor" :lang="locale" :aria-label="t('binding')">
    <div class="split">
      <h2>{{ t('binding') }}</h2>
      <button type="button" :disabled="view.loading" @click="refresh()">
        {{ t(view.loading ? 'loading' : 'refresh') }}
      </button>
    </div>
    <p v-if="view.loadError" role="alert">
      {{ t('loadError') }} {{ view.data ? t('stale') : '' }}
    </p>
    <p v-if="!profile" role="status">{{ t('noProfile') }}</p>
    <template v-else-if="view.data">
      <p v-if="!lines.length" role="status">{{ t('noItems') }}</p>
      <template v-else>
        <p>{{ t('editHint', { name: profile.name }) }}</p>
        <label class="field">
          {{ t('chooseLine') }}
          <select v-model="selected" :disabled="view.submitting">
            <option value="">{{ t('placeholder') }}</option>
            <option v-for="item in lines" :key="item.id" :value="item.id" :disabled="!item.canBind">
              {{ t('option', { line: item.name, status: t(item.label), n: item.uses }) }}
            </option>
          </select>
        </label>
        <p v-if="selected && !line?.canBind" role="alert">{{ t('cannotBind') }}</p>
        <p v-else-if="line">{{ t('expires', { time: line.expiry }) }}</p>
        <button class="primary" type="button" :disabled="!line?.canBind || view.submitting" @click="open">
          {{ t('bind') }}
        </button>
      </template>
    </template>
    <p v-if="bound" class="notice" role="status">{{ t('bound') }}</p>
    <BindingDialog ref="binding" :t="t" :lines="lines" :profiles="profiles" :profile-id="profileId ?? ''"
      :busy="view.submitting" :bind="bind" @bound="onBound" />
  </section>
</template>

<style scoped src="./residential.css"></style>
<style scoped>
.editor { background: white; border: 1px solid #d9e2ec; border-radius: 14px; padding: 18px; }
</style>
