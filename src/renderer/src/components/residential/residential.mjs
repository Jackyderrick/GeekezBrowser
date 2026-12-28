export const plans = [
  { days: 30, cents: 6000 },
  { days: 90, cents: 15000 },
  { days: 365, cents: 50000 }
]

const threeDays = 3 * 86400000
const statuses = ['pending', 'expired', 'failed', 'locking', 'paid_pending_fulfillment', 'fulfilled']
const terminal = ['expired', 'failed', 'fulfilled']
const validId = value => typeof value === 'string' && value.trim() !== ''
const validTime = value => Number.isSafeInteger(value) && Math.abs(value) <= 8640000000000000
const count = value => Number.isSafeInteger(value) && value >= 0

export function stock(data) {
  const value = data?.regions.find(row => row.region === 'US')?.available
  return count(value) ? value : 0
}

export function itemStatus(item, now = Date.now()) {
  const left = item.expiresAt - now
  const expired = left <= 0
  const inGrace = expired && left >= -threeDays
  const canBind = item.active === true && !expired
  const canRenew = item.renewable === true && left >= -threeDays
  const label = expired ? (inGrace ? 'grace' : 'pastGrace')
    : !canBind ? 'inactive' : left <= threeDays ? 'expiring' : 'active'
  return { expired, inGrace, canBind, canRenew, label }
}

export function quote(data, { days, quantity, renewId }, now = Date.now()) {
  const plan = plans.find(row => row.days === days)
  if (!plan || !Number.isInteger(quantity) || quantity < 1) return null
  if (renewId !== undefined) {
    const item = data?.items.find(row => row.id === renewId)
    if (!item || quantity !== 1 || !itemStatus(item, now).canRenew) return null
  } else if (quantity > Math.min(20, stock(data))) return null
  return plan.cents * quantity
}

export function money(cents, locale) {
  return new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'zh-CN', {
    style: 'currency', currency: 'CNY'
  }).format(cents / 100)
}

export function dateTime(value, timezone, locale) {
  if (!validTime(value)) return ''
  try {
    return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'zh-CN', {
      timeZone: timezone, year: 'numeric', month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit', timeZoneName: 'short'
    }).format(value)
  } catch {
    return ''
  }
}

function readState(result) {
  const data = result?.data
  if (result?.ok !== true || !Array.isArray(data?.regions) ||
      !Array.isArray(data.orders) || !Array.isArray(data.items)) return null
  const regions = data.regions.filter(row => row?.region === 'US')
    .map(({ region, available }) => ({ region, available: count(available) ? available : 0 }))
  const orders = data.orders.map(({ id, amount, quantity, days, deadline, status }) => {
    if (!validId(id) || !count(amount) || !count(quantity) || !count(days)) throw new Error()
    return { id, amount, quantity, days, deadline: validTime(deadline) ? deadline : null,
      status: statuses.includes(status) ? status : 'unknown' }
  })
  const items = data.items.map(({ id, region, timezone, expiresAt, uses, active, renewable }) => {
    if (!validId(id) || !validTime(expiresAt) || !count(uses)) throw new Error()
    return { id, region, timezone: typeof timezone === 'string' && timezone ? timezone : null,
      expiresAt, uses, active: active === true, renewable: renewable === true }
  })
  return { regions, orders, items }
}

export function bindingPayload(item, profileId, profiles, consent, now = Date.now()) {
  if (!item || !itemStatus(item, now).canBind || !validId(item.id) || !count(item.uses)) return null
  if (item.uses > 0 && consent.reuse !== true) return null
  const payload = { id: item.id, confirmed: true }
  if (profileId !== undefined) {
    if (!validId(profileId) || !profiles.some(row => row.id === profileId) ||
        consent.replace !== true) return null
    payload.profileId = profileId
  }
  return payload
}

export function initialView() {
  return { data: null, loading: false, loadError: false, submitting: false, orderId: null, timedOut: false }
}

export function createResidential(invoke, view) {
  const requests = new Map()
  const watching = new Map()
  let timer
  let flight
  let repeat = false
  let stopped = false

  function stopPolling() {
    if (timer !== undefined) clearInterval(timer)
    timer = undefined
  }

  function apply(data) {
    if (!watching.size && view.data) {
      const previous = new Map(view.data.orders.map(order => [order.id, order.status]))
      const changed = data.orders.find(order => previous.has(order.id) && previous.get(order.id) !== order.status)
      if (changed && changed.id !== view.orderId) {
        view.orderId = changed.id
        view.timedOut = false
      }
    }
    view.data = data
    for (const order of data.orders) {
      if (terminal.includes(order.status)) {
        watching.delete(order.id)
        if (order.id === view.orderId) view.timedOut = false
      }
    }
    if (!watching.size) stopPolling()
  }

  async function load() {
    if (stopped) return false
    let data
    do {
      repeat = false
      try {
        data = readState(await invoke('proxy-shop-state'))
      } catch {
        data = null
      }
    } while (repeat && !stopped)
    flight = undefined
    if (stopped) return false
    view.loading = false
    view.loadError = !data
    if (data) apply(data)
    return !!data
  }

  function refresh(force = false) {
    if (stopped) return Promise.resolve(false)
    if (flight) {
      if (force === true) repeat = true
      return flight
    }
    view.loading = true
    flight = Promise.resolve().then(load)
    return flight
  }

  function poll() {
    for (const [id, end] of watching) {
      if (Date.now() >= end) {
        watching.delete(id)
        if (view.orderId === id) view.timedOut = true
      }
    }
    if (watching.size) refresh()
    else stopPolling()
  }

  async function checkout(selection) {
    if (stopped || view.submitting || quote(view.data, selection) === null) return null
    const { days, quantity, renewId } = selection
    const params = { region: 'US', days, quantity }
    if (renewId !== undefined) params.renewId = renewId
    const key = JSON.stringify(params)
    view.submitting = true
    try {
      if (!requests.has(key)) requests.set(key, crypto.randomUUID())
      const result = await invoke('proxy-shop-order', { requestId: requests.get(key), ...params })
      if (result?.error?.code === 'OUT_OF_STOCK') requests.delete(key)
      if (stopped || result?.ok !== true || !validId(result.data?.id)) return null
      const { id, checkoutUrl } = result.data
      if (typeof checkoutUrl !== 'string') return null
      const url = new URL(checkoutUrl)
      if (url.protocol !== 'https:' || url.username || url.password) return null
      requests.delete(key)
      view.orderId = id
      view.timedOut = false
      watching.set(id, Date.now() + 120000)
      if (timer === undefined) timer = setInterval(poll, 3000)
      refresh(true)
      return checkoutUrl
    } catch {
      return null
    } finally {
      if (!stopped) view.submitting = false
    }
  }

  async function bind(id, profileId, profiles, consent) {
    if (stopped || view.submitting) return null
    const item = view.data?.items.find(row => row.id === id)
    const payload = bindingPayload(item, profileId, profiles, consent)
    if (!payload) return null
    view.submitting = true
    try {
      const result = await invoke('proxy-shop-bind', payload)
      if (stopped || result?.ok === false || !validId(result?.id)) return null
      refresh(true)
      return result.id
    } catch {
      return null
    } finally {
      if (!stopped) view.submitting = false
    }
  }

  function stop() {
    stopped = true
    stopPolling()
    watching.clear()
    requests.clear()
  }

  return { refresh, checkout, bind, stop }
}
