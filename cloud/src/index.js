import { Hono } from 'hono'
import { accountRoutes } from './account-routes.js'
import { adminConsoleRoute } from './admin-console-page.js'
import { adminRoutes } from './admin-routes.js'
import { authRoutes } from './auth-routes.js'
import { ipGeoRoutes } from './ip-geo-routes.js'
import { kernelRoutes } from './kernel-routes.js'
import { respondError, respondSuccess } from './json-responses.js'
import { paymentRoutes } from './payment-routes.js'
import { InventoryAdapterError } from './inventory-adapter.js'
import { proxyShopRoutes } from './proxy-shop-routes.js'
import { retryDueProxyOrders } from './proxy-fulfillment.js'
import { syncRoutes } from './sync-routes.js'

const workerApp = new Hono()

workerApp.get('/api/health', async (context) => {
  const plansRow = await context.env.DB.prepare('SELECT COUNT(*) AS cnt FROM plans').first()
  const plansCount = Number(plansRow?.cnt ?? 0)
  return respondSuccess(context, { status: 'healthy', plansCount })
})

workerApp.route('/', authRoutes)
workerApp.route('/', accountRoutes)
workerApp.route('/', adminRoutes)
workerApp.route('/', syncRoutes)
workerApp.route('/', ipGeoRoutes)
workerApp.route('/', kernelRoutes)
workerApp.route('/', paymentRoutes)
workerApp.route('/', proxyShopRoutes)
workerApp.route('/', adminConsoleRoute)

workerApp.notFound((context) => respondError(context, 'NOT_FOUND', '接口不存在', 404))

workerApp.onError((error, context) => {
  if (error instanceof InventoryAdapterError) return context.json({ error: error.code, message: error.message }, error.status)
  const errorDetail = error && error.stack ? error.stack : error
  console.error('[geekez-cloud-api] unhandled error:', errorDetail)
  return respondError(context, 'INTERNAL_ERROR', '服务内部错误', 500)
})

workerApp.scheduled = async (_event, environment) => retryDueProxyOrders(environment)

export default workerApp
