import { Hono } from 'hono'
import { respondError, respondSuccess } from './json-responses.js'

const NO_STORE_CACHE_CONTROL = 'no-store, no-cache, must-revalidate'
const NO_CACHE_PRAGMA = 'no-cache'
const UNKNOWN_COUNTRY_CODES = new Set(['XX', 'T1'])

const normalizeText = (value) => (value === undefined || value === null ? '' : String(value).trim())

const normalizeCountryCode = (value) => {
  const countryCode = normalizeText(value).toUpperCase()
  return UNKNOWN_COUNTRY_CODES.has(countryCode) ? '' : countryCode
}

const normalizeCoordinate = (value) => {
  if (value === undefined || value === null) return null
  const coordinateText = String(value).trim()
  if (coordinateText.length === 0) return null
  const coordinateNumber = Number(coordinateText)
  return Number.isFinite(coordinateNumber) ? coordinateNumber : null
}

const normalizeAsn = (value) => {
  if (value === undefined || value === null) return null
  const asnText = String(value).trim()
  if (asnText.length === 0) return null
  const asnNumber = Number(asnText)
  return Number.isInteger(asnNumber) && asnNumber > 0 ? asnNumber : null
}

const readHeaderText = (context, headerName) => normalizeText(context.req.header(headerName))

const readForwardedFirstSegment = (context) =>
  normalizeText(context.req.header('x-forwarded-for'))
    .split(',')
    .map((forwardedSegment) => forwardedSegment.trim())
    .find((forwardedSegment) => forwardedSegment.length > 0) || ''

const resolveClientIp = (context) =>
  readHeaderText(context, 'cf-connecting-ip') ||
  readForwardedFirstSegment(context) ||
  readHeaderText(context, 'x-real-ip')

const applyNoStoreHeaders = (context) => {
  context.header('Cache-Control', NO_STORE_CACHE_CONTROL)
  context.header('Pragma', NO_CACHE_PRAGMA)
}

const buildIpGeoPayload = (clientIp, cloudflareGeo) => ({
  ip: normalizeText(clientIp),
  country: normalizeCountryCode(cloudflareGeo.country),
  region: normalizeText(cloudflareGeo.region),
  regionCode: normalizeText(cloudflareGeo.regionCode),
  city: normalizeText(cloudflareGeo.city),
  postalCode: normalizeText(cloudflareGeo.postalCode),
  timezone: normalizeText(cloudflareGeo.timezone),
  latitude: normalizeCoordinate(cloudflareGeo.latitude),
  longitude: normalizeCoordinate(cloudflareGeo.longitude),
  asn: normalizeAsn(cloudflareGeo.asn),
  asOrganization: normalizeText(cloudflareGeo.asOrganization),
  colo: normalizeText(cloudflareGeo.colo),
  source: 'cloudflare-worker'
})

export const ipGeoRoutes = new Hono()

ipGeoRoutes.get('/api/ip-geo', (context) => {
  applyNoStoreHeaders(context)
  const clientIp = resolveClientIp(context)
  if (!clientIp) {
    return respondError(context, 'IP_GEO_UNAVAILABLE', '无法识别客户端出口 IP', 503)
  }
  const cloudflareGeo = context.req.raw?.cf || {}
  return respondSuccess(context, buildIpGeoPayload(clientIp, cloudflareGeo))
})
