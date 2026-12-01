export const normalizeEmail = (emailValue) => String(emailValue ?? '').trim().toLowerCase()

export const isValidEmail = (emailValue) =>
  emailValue.length > 0 && emailValue.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue)

export const isValidPassword = (passwordValue) =>
  typeof passwordValue === 'string' && passwordValue.length >= 8 && passwordValue.length <= 128

export const normalizeDeviceId = (deviceIdValue) => String(deviceIdValue ?? '').trim()

export const isValidDeviceId = (deviceIdValue) =>
  deviceIdValue.length > 0 && deviceIdValue.length <= 100

export const normalizeDeviceName = (deviceNameValue) => {
  const trimmedName = String(deviceNameValue ?? '').trim()
  return trimmedName.length > 0 ? trimmedName.slice(0, 100) : 'Unknown Device'
}

export const normalizeOperatingSystem = (osValue) => {
  const trimmedOs = String(osValue ?? '').trim()
  return trimmedOs.length > 0 ? trimmedOs.slice(0, 50) : 'unknown'
}

export const parseIntegerValue = (rawValue) => {
  if (rawValue === null || rawValue === undefined || rawValue === '') return null
  const parsedValue = Number(rawValue)
  return Number.isInteger(parsedValue) ? parsedValue : null
}

export const toUnixSeconds = (dateTimeValue) => {
  if (dateTimeValue === null || dateTimeValue === undefined || dateTimeValue === '') return null
  if (typeof dateTimeValue === 'number' && Number.isInteger(dateTimeValue)) return dateTimeValue
  const parsedMilliseconds = Date.parse(String(dateTimeValue))
  if (Number.isNaN(parsedMilliseconds)) return null
  return Math.floor(parsedMilliseconds / 1000)
}
