import { Hono } from 'hono'

const workerApp = new Hono()

const respondSuccess = (context, data) => context.json({ ok: true, data })

const respondError = (context, errorCode, message, httpStatus = 400) =>
  context.json({ ok: false, error: { code: errorCode, message } }, httpStatus)

workerApp.get('/api/health', async (context) => {
  const plansRow = await context.env.DB.prepare('SELECT COUNT(*) AS cnt FROM plans').first()
  const plansCount = Number(plansRow?.cnt ?? 0)
  return respondSuccess(context, { status: 'healthy', plansCount })
})

workerApp.notFound((context) => respondError(context, 'NOT_FOUND', '接口不存在', 404))

workerApp.onError((error, context) => {
  const errorDetail = error && error.stack ? error.stack : error
  console.error('[geekez-cloud-api] unhandled error:', errorDetail)
  return respondError(context, 'INTERNAL_ERROR', '服务内部错误', 500)
})

export default workerApp
