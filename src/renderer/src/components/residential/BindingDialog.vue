<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { bindingPayload } from './residential.mjs'

const props = defineProps({
  t: { type: Function, required: true },
  lines: { type: Array, required: true },
  profiles: { type: Array, required: true },
  profileId: String,
  bind: { type: Function, required: true },
  busy: Boolean
})
const emit = defineEmits(['bound'])
const dialog = ref(null)
const id = ref('')
const target = ref('')
const consent = reactive({ reuse: false, replace: false })
const failed = ref(false)
const line = computed(() => props.lines.find(item => item.id === id.value))
const profile = computed(() => props.profiles.find(item => item.id === target.value))
const replacing = computed(() => props.profileId !== undefined || target.value !== '')
const destination = computed(() => replacing.value ? target.value : undefined)
const canSubmit = computed(() => !!bindingPayload(line.value, destination.value, props.profiles, consent))

function reset() {
  consent.reuse = false
  consent.replace = false
  failed.value = false
}

watch([target, () => line.value?.uses, () => line.value?.canBind, () => profile.value?.name], reset, { flush: 'sync' })
watch(() => props.profileId, () => {
  reset()
  dialog.value?.close()
})

async function open(itemId) {
  if (props.busy || dialog.value.open) return
  id.value = itemId
  target.value = props.profileId ?? ''
  reset()
  await nextTick()
  dialog.value?.showModal()
}

function close() {
  if (!props.busy) dialog.value.close()
}

async function submit() {
  if (props.busy || !canSubmit.value) return
  failed.value = false
  const result = await props.bind(id.value, destination.value, props.profiles, consent)
  if (!dialog.value) return
  if (!result) {
    reset()
    failed.value = true
    return
  }
  dialog.value.close()
  emit('bound', result)
}

defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" class="residential" :aria-label="t('bind')" @cancel.prevent="close">
    <h2>{{ t('bind') }}</h2>
    <div v-if="line" class="summary">
      <strong>{{ line.name }}</strong>
      <span>{{ t('uses', { n: line.uses }) }}</span>
      <span>{{ t('expires', { time: line.expiry }) }}</span>
    </div>
    <template v-if="line?.canBind">
      <label v-if="profileId === undefined" class="field">
        {{ t('target') }}
        <select v-model="target" :disabled="busy">
          <option value="">{{ t('newProfile') }}</option>
          <option v-for="entry in profiles" :key="entry.id" :value="entry.id">
            {{ t('replaceProfile', { name: entry.name }) }}
          </option>
        </select>
      </label>
      <p v-if="replacing && !profile" role="alert">{{ t('noProfile') }}</p>
      <p v-else-if="replacing" class="warning">{{ t('replaceWarning', { name: profile.name }) }}</p>
      <label v-if="line.uses > 0" class="consent">
        <input v-model="consent.reuse" type="checkbox" :disabled="busy">
        {{ t('reuse') }}
      </label>
      <label v-if="replacing && profile" class="consent">
        <input v-model="consent.replace" type="checkbox" :disabled="busy">
        {{ t('replace', { name: profile.name }) }}
      </label>
    </template>
    <p v-else role="alert">{{ t('cannotBind') }}</p>
    <p v-if="failed" role="alert">{{ t('bindError') }}</p>
    <div class="actions">
      <button type="button" :disabled="busy" @click="close">{{ t('cancel') }}</button>
      <button type="button" :class="replacing ? 'danger' : 'primary'" :disabled="busy || !canSubmit" @click="submit">
        {{ t(busy ? 'working' : replacing ? 'replaceFinal' : 'create') }}
      </button>
    </div>
  </dialog>
</template>

<style scoped src="./residential.css"></style>
<style scoped>
.consent { display: flex; gap: 10px; align-items: flex-start; margin-block: 16px; }
.consent input { width: 18px; height: 18px; min-height: 0; flex: none; margin: 2px 0; accent-color: #12665c; }
</style>
