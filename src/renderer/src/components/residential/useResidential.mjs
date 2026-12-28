import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { createResidential, dateTime, initialView, itemStatus } from './residential.mjs'
import { lineName, translate } from './messages.mjs'

export function useResidential(props, emit) {
  const t = (key, values) => translate(props.locale, key, values)
  const view = reactive(initialView())
  const { refresh, checkout, bind, stop } = createResidential((...args) => props.invoke(...args), view)
  const now = ref(Date.now())
  const binding = ref(null)
  const bound = ref(false)
  const formatted = computed(() => (view.data?.items ?? []).map((item, index) => ({
    ...item,
    name: lineName(t, item, index),
    expiry: dateTime(item.expiresAt, item.timezone, props.locale) || t('timeUnknown')
  })))
  const lines = computed(() => formatted.value.map(item => ({
    ...item, ...itemStatus(item, now.value)
  })))

  function onBound(id) {
    bound.value = props.profileId === undefined || props.profileId === id
    emit('bound', id)
  }

  function focus() {
    now.value = Date.now()
    refresh(true)
  }

  let timer
  onMounted(() => {
    focus()
    window.addEventListener('focus', focus)
    timer = setInterval(() => { now.value = Date.now() }, 1000)
  })
  onBeforeUnmount(() => {
    stop()
    clearInterval(timer)
    window.removeEventListener('focus', focus)
  })

  return { view, lines, now, t, refresh, checkout, bind, binding, bound, onBound }
}
