export const respondSuccess = (context, data, httpStatus = 200) =>
  context.json({ ok: true, data }, httpStatus)

export const respondError = (context, errorCode, message, httpStatus = 400) =>
  context.json({ ok: false, error: { code: errorCode, message } }, httpStatus)
