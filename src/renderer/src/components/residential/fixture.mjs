export function sampleState(now = Date.now()) {
  const day = 86400000
  return {
    regions: [{ region: 'US', available: 8 }],
    orders: [{id: 'demo-1', amount: 12000, quantity: 2, days: 30, deadline: now + 900000, status: 'pending'}],
    items: [
      ['west','Los Angeles','America/Los_Angeles',20,0],
      ['east','New York','America/New_York',2,2],
      ['central','Chicago','America/Chicago',-1,1],
      ['mountain','Denver','America/Denver',-4,0]
    ].map(([id,region,timezone,days,uses]) => ({
      id,region,timezone,expiresAt:now + days * day,uses,active:days > 0,renewable:days >= -3
    }))
  }
}

export const profiles = [{id:'demo-a', name:'Demo A'},{id:'demo-b', name:'Demo B'}]

export function createMock() {
  const data = sampleState()
  return async (channel,input) => {
    if (channel === 'proxy-shop-state') return {ok:true,data:structuredClone(data)}
    if (channel === 'proxy-shop-order') return {ok:true,data:{id:'demo-1',checkoutUrl:'https://example.invalid/mock'}}
    if (channel === 'proxy-shop-bind') return {id:input.profileId || 'demo-new'}
    throw new Error('UNSUPPORTED')
  }
}
