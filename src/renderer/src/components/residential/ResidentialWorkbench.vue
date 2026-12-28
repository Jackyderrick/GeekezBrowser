<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue'
import BindingDialog from './BindingDialog.vue'
import { useResidential } from './useResidential.mjs'
import { dateTime, money, plans, quote, stock } from './residential.mjs'

const props = defineProps({
  invoke: { type: Function, required: true },
  profiles: { type: Array, required: true },
  locale: { type: String, default: 'zh' }
})
const emit = defineEmits(['checkout', 'bound'])
const { t, view, lines, now, refresh, checkout, bind, binding, bound, onBound } = useResidential(props, emit)
const section = ref('store')
const synced = ref('')
const available = computed(() => stock(view.data))
const units = n => t(n === 1 ? 'unit' : 'units', { n })
const detail = (label, value) => t('detail', { label, value })
const maximum = computed(() => Math.min(20, available.value))
const orders = computed(() => (view.data?.orders ?? []).map((order, index) => ({
  ...order,
  label: t('order', { n: index + 1 }),
  deadlineText: dateTime(order.deadline, undefined, props.locale) || t('timeUnknown'),
  amountText: money(order.amount, props.locale)
})))
const tracked = computed(() => orders.value.find(order => order.id === view.orderId))

const dialog = ref(null)
const orderError = ref(false)
const selection = reactive({ days: 30, quantity: 1, renewId: undefined })
const renewing = computed(() => selection.renewId !== undefined)
const renewal = computed(() => lines.value.find(item => item.id === selection.renewId))
const total = computed(() => quote(view.data, selection, now.value))
const orderTitle = computed(() => t(renewing.value ? 'renew' : 'purchase'))
watch(selection, () => { orderError.value = false })

async function openOrder(days, renewId) {
  if (view.submitting || dialog.value.open) return
  Object.assign(selection, { days, quantity: 1, renewId })
  orderError.value = false
  await nextTick()
  dialog.value?.showModal()
}

function cancelOrder() {
  if (!view.submitting) dialog.value.close()
}

async function submitOrder() {
  if (view.submitting || total.value === null) return
  orderError.value = false
  const url = await checkout(selection)
  if (!dialog.value) return
  if (!url) {
    orderError.value = true
    return
  }
  dialog.value.close()
  emit('checkout', url)
}

async function sync(id) {
  synced.value = ''
  if (await refresh(true)) synced.value = id
}

function openBinding(id) {
  bound.value = false
  binding.value.open(id)
}
</script>

<template>
  <section class="residential workbench" :lang="locale" :aria-label="t('title')">
    <header class="split">
      <div>
        <span class="eyebrow">{{ t('subtitle') }}</span>
        <h1>{{ t('title') }}</h1>
      </div>
      <button type="button" :disabled="view.loading" @click="refresh()">
        {{ t(view.loading ? 'loading' : 'refresh') }}
      </button>
    </header>

    <nav :aria-label="t('navigation')">
      <button v-for="key in ['store', 'owned', 'orders']" :key="key" type="button"
        :aria-pressed="section === key" @click="section = key">
        {{ t(key) }}
        <span v-if="view.data && key !== 'store'">{{ key === 'orders' ? orders.length : lines.length }}</span>
      </button>
    </nav>

    <div aria-live="polite">
      <p v-if="view.loading && !view.data">{{ t('loading') }}</p>
      <p v-if="view.orderId" class="notice">
        {{ tracked ? detail(tracked.label, t('notice_' + tracked.status)) : t('checkoutSent') }}
        <span v-if="view.timedOut">{{ t('pollEnded') }}</span>
      </p>
      <p v-if="bound && section === 'owned'" class="notice">{{ t('bound') }}</p>
    </div>
    <p v-if="view.loadError" role="alert">
      {{ t('loadError') }} {{ view.data ? t('stale') : '' }}
    </p>

    <template v-if="view.data">
      <section v-if="section === 'store'" :aria-label="t('store')">
        <div class="market split">
          <div>
            <h2>{{ t('market') }}</h2>
            <p>{{ t('zoneNote') }}</p>
            <p>{{ t('rules') }}</p>
          </div>
          <div class="inventory">
            <span>{{ t('available') }}</span>
            <strong>{{ units(available) }}</strong>
          </div>
        </div>
        <div class="split terms">
          <h2>{{ t('choosePlan') }}</h2>
          <span>{{ t('pricing') }}</span>
        </div>
        <p v-if="!available" class="warning" role="status">{{ t('soldOut') }}</p>
        <div class="plans">
          <article v-for="plan in plans" :key="plan.days" class="card">
            <h3>{{ t('days', { n: plan.days }) }}</h3>
            <div class="price">
              <strong>{{ money(plan.cents, locale) }}</strong>
              <span>{{ t('perLine') }}</span>
            </div>
            <button type="button" class="primary" :disabled="!available || view.submitting"
              :aria-label="t('buyPlan', { n: plan.days })" @click="openOrder(plan.days)">
              {{ t('buy') }}
            </button>
          </article>
        </div>
      </section>

      <section v-else-if="section === 'owned'" :aria-label="t('owned')">
        <p v-if="!lines.length" class="empty">{{ t('noItems') }}</p>
        <template v-else>
          <p>{{ t('rules') }}</p>
          <p>{{ t('syncNote') }}</p>
          <div class="rows">
            <article v-for="item in lines" :key="item.id" class="card">
              <div class="split">
                <div>
                  <div class="heading">
                    <h3>{{ item.name }}</h3>
                    <span class="badge" :class="item.label">{{ t(item.label) }}</span>
                  </div>
                  <p>{{ t('expires', { time: item.expiry }) }}</p>
                  <span>{{ t('uses', { n: item.uses }) }}</span>
                </div>
                <div class="actions">
                  <button type="button" :disabled="view.loading || view.submitting"
                    :aria-label="detail(t('sync'), item.name)" @click="sync(item.id)">
                    {{ t('sync') }}
                  </button>
                  <button type="button" :disabled="!item.canRenew || view.submitting"
                    :aria-label="detail(t(item.canRenew ? 'renew' : 'unavailable'), item.name)"
                    @click="openOrder(30, item.id)">
                    {{ t(item.canRenew ? 'renew' : 'unavailable') }}
                  </button>
                  <button type="button" class="primary" :disabled="!item.canBind || view.submitting"
                    :aria-label="detail(t('bind'), item.name)"
                    @click="openBinding(item.id)">
                    {{ t('bind') }}
                  </button>
                </div>
              </div>
              <p v-if="synced === item.id" role="status" class="notice">{{ t('synced') }}</p>
            </article>
          </div>
        </template>
      </section>

      <section v-else :aria-label="t('orders')">
        <p v-if="!orders.length" class="empty">{{ t('noOrders') }}</p>
        <div v-else class="rows">
          <article v-for="order in orders" :key="order.id" class="card split">
            <div>
              <div class="heading">
                <h3>{{ order.label }}</h3>
                <span class="badge" :class="order.status">{{ t(order.status) }}</span>
              </div>
              <p>{{ t('orderDetails', { days: order.days, units: units(order.quantity) }) }}</p>
              <span v-if="order.status === 'pending'">{{ t('deadline', { time: order.deadlineText }) }}</span>
            </div>
            <div class="amount">
              <strong>{{ order.amountText }}</strong>
              <p>{{ t('notice_' + order.status) }}</p>
            </div>
          </article>
        </div>
      </section>
    </template>

    <dialog ref="dialog" class="residential" :aria-label="orderTitle" @cancel.prevent="cancelOrder">
      <form novalidate @submit.prevent="submitOrder">
        <h2>{{ orderTitle }}</h2>
        <div class="summary">
          <strong>{{ renewing ? renewal?.name : t('market') }}</strong>
          <span v-if="renewing">{{ t('single') }}</span>
          <span v-else>{{ detail(t('available'), units(available)) }}</span>
        </div>
        <label class="field">
          {{ t('duration') }}
          <select v-model="selection.days" :disabled="view.submitting">
            <option v-for="plan in plans" :key="plan.days" :value="plan.days">
              {{ detail(t('days', { n: plan.days }), money(plan.cents, locale)) }}
            </option>
          </select>
        </label>
        <label v-if="!renewing" class="field">
          {{ t('quantity') }}
          <input v-model.number="selection.quantity" type="number" min="1" :max="maximum" step="1"
            required :aria-invalid="total === null" :disabled="view.submitting">
          <span v-if="maximum">{{ t('range', { max: maximum }) }}</span>
        </label>
        <p v-if="renewing && total === null" role="alert">{{ t('unavailable') }}</p>
        <p v-if="!renewing && !maximum" role="alert">{{ t('soldOut') }}</p>
        <div v-if="total !== null" class="split total" aria-live="polite">
          <span>{{ t('total') }}</span>
          <strong>{{ money(total, locale) }}</strong>
        </div>
        <p v-if="orderError" role="alert">{{ t('orderError') }}</p>
        <div class="actions">
          <button type="button" :disabled="view.submitting" @click="cancelOrder">{{ t('cancel') }}</button>
          <button type="submit" class="primary" :disabled="view.submitting || total === null">
            {{ t(view.submitting ? 'working' : 'pay') }}
          </button>
        </div>
      </form>
    </dialog>

    <BindingDialog ref="binding" :t="t" :lines="lines" :profiles="profiles"
      :busy="view.submitting" :bind="bind" @bound="onBound" />
  </section>
</template>

<style scoped src="./residential.css"></style>

<style scoped>
.workbench {
  max-width: 1140px;
  margin-inline: auto;
  padding: clamp(16px, 3vw, 36px);
  background: #f5f8fb;
  border-radius: 18px;
}
.eyebrow { font-size: 13px; color: #12665c; font-weight: 650; }
nav { display: flex; gap: 5px; flex-wrap: wrap; margin: 22px 0; border-bottom: 1px solid #d4dfe7; }
nav button { background: transparent; border: 0; border-radius: 6px 6px 0 0; color: #4c6075; padding: 10px 14px; }
nav button[aria-pressed="true"] { color: #075e54; box-shadow: inset 0 -3px #157468; background: #e3f2ee; }
nav span { margin-inline-start: 4px; font-size: 12px; }
.market {
  background: linear-gradient(115deg, #e3f4ee, #eaf3fa);
  border: 1px solid #cbe5de;
  border-radius: 14px;
  padding: clamp(16px, 3vw, 28px);
  gap: 20px;
}
.market > div:first-child { flex: 1 1 360px; }
.market p { color: #385164; margin: 6px 0 0; }
.inventory { padding: 14px 22px; border-radius: 12px; background: #ffffffcc; color: #12665c; }
.inventory strong { display: block; font-size: 24px; color: inherit; }
.terms { margin: 28px 0 14px; }
.plans, .rows { display: grid; gap: 14px; }
.plans { grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); }
.rows { margin-top: 18px; grid-template-columns: minmax(0, 1fr); }
.card { background: #fff; border: 1px solid #dae4ec; padding: 19px; border-radius: 14px; }
.card p { margin: 5px 0; }
.plans button { width: 100%; }
.price, .heading { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
.price { margin: 12px 0 20px; }
.price strong { font-size: 26px; letter-spacing: -0.02em; }
.badge { font-size: 12px; font-weight: 600; border-radius: 20px; background: #eef2f6; padding: 3px 10px; }
.active, .fulfilled { color: #075847; background: #dff5ec; }
.expiring, .grace, .paid_pending_fulfillment { color: #814300; background: #fff1ce; }
.failed, .pastGrace { color: #942936; background: #fee9ea; }
.pending, .locking { color: #244d87; background: #e6f0fe; }
.amount { max-width: 34ch; }
.amount strong, .total strong { font-size: 20px; }
.total { margin: 20px 0; padding-top: 14px; border-top: 1px solid #dee6ee; }
.empty { padding: 40px 16px; text-align: center; background: white; border-radius: 12px; }
@media (max-width: 520px) {
  nav button { padding: 9px 7px; flex: 1 1 auto; }
  .card { padding: 14px; }
  .card .actions { justify-content: start; }
}
</style>
