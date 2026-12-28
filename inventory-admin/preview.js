'use strict'

window.createInventoryPreview = function () {
  const base = Date.now()
  const items = []
  const counts = { available: 0, reserved: 0, active: 0, expired: 0, released: 0 }

  function appendItem(status, minutes = null) {
    counts[status]++
    items.push({
      id: 'inv_us_' + String(1280 + items.length).padStart(5, '0'),
      sku: 'us_res_static',
      status,
      expiresAt: minutes === null ? null : new Date(base + minutes * 60000).toISOString()
    })
  }

  for (let group = 0; group < 4; group++) {
    appendItem('available')
    appendItem('active', 18480 + group * 60)
    appendItem('reserved', 13 - group)
    appendItem('available')
    appendItem('expired', -300 - group * 60)
    appendItem('active', 480 + group * 30)
    appendItem('released')
    appendItem('available')
    appendItem('active', 6030 + group * 30)
    appendItem('available')
    appendItem('available')
    appendItem('available')
  }

  return async quantity => {
    if (quantity === undefined) return { items, counts }
    for (let index = 0; index < quantity; index++) appendItem('available')
    return { created: quantity }
  }
}
