import workerApp from '../src/index.js'

const IP_GEO_PATH = 'https://geekez-cloud-api.example/api/ip-geo'
const NO_STORE_CACHE_CONTROL = 'no-store, no-cache, must-revalidate'
const NO_CACHE_PRAGMA = 'no-cache'

let checkCount = 0
let failureCount = 0

const reportCheck = (passed, label, detail) => {
  checkCount += 1
  if (!passed) failureCount += 1
  console.log(`${passed ? 'PASS' : 'FAIL'} | ${label}${detail ? ` | ${detail}` : ''}`)
}

const expectValue = (label, actualValue, expectedValue) => {
  reportCheck(
    actualValue === expectedValue,
    label,
    `expected=${JSON.stringify(expectedValue)} actual=${JSON.stringify(actualValue)}`
  )
}

const buildRequest = (headers = {}, cloudflareGeo) => {
  const request = new Request(IP_GEO_PATH, { method: 'GET', headers })
  if (cloudflareGeo !== undefined) request.cf = cloudflareGeo
  return request
}

const callIpGeo = async (headers = {}, cloudflareGeo) => {
  const response = await workerApp.fetch(buildRequest(headers, cloudflareGeo), {})
  const responseBody = await response.json()
  return {
    status: response.status,
    body: responseBody,
    cacheControl: response.headers.get('cache-control'),
    pragma: response.headers.get('pragma')
  }
}

const expectNoStoreHeaders = (label, result) => {
  reportCheck(
    result.cacheControl === NO_STORE_CACHE_CONTROL,
    `${label} sets Cache-Control`,
    `expected=${NO_STORE_CACHE_CONTROL} actual=${result.cacheControl}`
  )
  reportCheck(
    result.pragma === NO_CACHE_PRAGMA,
    `${label} sets Pragma`,
    `expected=${NO_CACHE_PRAGMA} actual=${result.pragma}`
  )
}

const main = async () => {
  const fullGeoResponse = await callIpGeo(
    { 'cf-connecting-ip': '203.0.113.42', 'x-forwarded-for': '198.51.100.7', 'x-real-ip': '192.0.2.9' },
    {
      country: 'us',
      region: 'California',
      regionCode: 'CA',
      city: 'San Jose',
      postalCode: '95113',
      timezone: 'America/Los_Angeles',
      latitude: '37.3382',
      longitude: '-121.8863',
      asn: 13335,
      asOrganization: 'Cloudflare, Inc.',
      colo: 'SJC'
    }
  )
  expectValue('full geo response status', fullGeoResponse.status, 200)
  expectValue('full geo response ok flag', fullGeoResponse.body?.ok, true)
  expectValue('cf-connecting-ip wins over forwarded headers', fullGeoResponse.body?.data?.ip, '203.0.113.42')
  expectValue('country is upper case', fullGeoResponse.body?.data?.country, 'US')
  expectValue('region normalized', fullGeoResponse.body?.data?.region, 'California')
  expectValue('regionCode normalized', fullGeoResponse.body?.data?.regionCode, 'CA')
  expectValue('city normalized', fullGeoResponse.body?.data?.city, 'San Jose')
  expectValue('postalCode normalized', fullGeoResponse.body?.data?.postalCode, '95113')
  expectValue('timezone normalized', fullGeoResponse.body?.data?.timezone, 'America/Los_Angeles')
  expectValue('latitude converted to number', fullGeoResponse.body?.data?.latitude, 37.3382)
  expectValue('longitude converted to number', fullGeoResponse.body?.data?.longitude, -121.8863)
  expectValue('asn converted to number', fullGeoResponse.body?.data?.asn, 13335)
  expectValue('asOrganization normalized', fullGeoResponse.body?.data?.asOrganization, 'Cloudflare, Inc.')
  expectValue('colo normalized', fullGeoResponse.body?.data?.colo, 'SJC')
  expectValue('source is cloudflare-worker', fullGeoResponse.body?.data?.source, 'cloudflare-worker')
  expectNoStoreHeaders('full geo response', fullGeoResponse)

  const forwardedResponse = await callIpGeo(
    { 'x-forwarded-for': '  198.51.100.23 , 10.0.0.1', 'x-real-ip': '192.0.2.55' },
    { country: 'DE', city: 'Frankfurt', timezone: 'Europe/Berlin' }
  )
  expectValue('forwarded first non-empty segment is used', forwardedResponse.body?.data?.ip, '198.51.100.23')

  const realIpResponse = await callIpGeo({ 'x-real-ip': '192.0.2.77' }, { country: 'JP' })
  expectValue('x-real-ip fallback is used', realIpResponse.body?.data?.ip, '192.0.2.77')

  const missingIpResponse = await callIpGeo({}, { country: 'US' })
  expectValue('missing client ip status', missingIpResponse.status, 503)
  expectValue('missing client ip ok flag', missingIpResponse.body?.ok, false)
  expectValue('missing client ip error code', missingIpResponse.body?.error?.code, 'IP_GEO_UNAVAILABLE')
  expectNoStoreHeaders('missing client ip response', missingIpResponse)

  const unknownCountryResponse = await callIpGeo(
    { 'cf-connecting-ip': '203.0.113.10' },
    { country: 'XX', latitude: '', longitude: 'not-a-number', asn: 'unknown', city: '  ' }
  )
  expectValue('country XX normalized to empty string', unknownCountryResponse.body?.data?.country, '')
  expectValue('empty latitude normalized to null', unknownCountryResponse.body?.data?.latitude, null)
  expectValue('non numeric longitude normalized to null', unknownCountryResponse.body?.data?.longitude, null)
  expectValue('non numeric asn normalized to null', unknownCountryResponse.body?.data?.asn, null)
  expectValue('blank city normalized to empty string', unknownCountryResponse.body?.data?.city, '')

  const torCountryResponse = await callIpGeo({ 'cf-connecting-ip': '203.0.113.11' }, { country: 't1' })
  expectValue('country T1 normalized to empty string', torCountryResponse.body?.data?.country, '')

  const invalidAsnResponse = await callIpGeo(
    { 'cf-connecting-ip': '203.0.113.12' },
    { country: 'SG', asn: 0, latitude: 'Infinity', longitude: null }
  )
  expectValue('zero asn normalized to null', invalidAsnResponse.body?.data?.asn, null)
  expectValue('infinite latitude normalized to null', invalidAsnResponse.body?.data?.latitude, null)
  expectValue('null longitude normalized to null', invalidAsnResponse.body?.data?.longitude, null)

  const noCloudflareGeoResponse = await callIpGeo({ 'cf-connecting-ip': '203.0.113.13' })
  expectValue('missing cf object keeps empty country', noCloudflareGeoResponse.body?.data?.country, '')
  expectValue('missing cf object keeps empty timezone', noCloudflareGeoResponse.body?.data?.timezone, '')
  expectValue('missing cf object keeps null asn', noCloudflareGeoResponse.body?.data?.asn, null)
  expectValue('missing cf object keeps source', noCloudflareGeoResponse.body?.data?.source, 'cloudflare-worker')

  console.log(`SUMMARY | checks=${checkCount} failures=${failureCount}`)
  if (failureCount > 0) process.exitCode = 1
}

main().catch((unexpectedError) => {
  console.error('UNEXPECTED |', unexpectedError && unexpectedError.stack ? unexpectedError.stack : unexpectedError)
  process.exitCode = 1
})
