import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDirectory, '..');
const require = createRequire(import.meta.url);

let checkCount = 0;
let failureCount = 0;

const reportCheck = (passed, label, detail = '') => {
    checkCount += 1;
    if (!passed) failureCount += 1;
    console.log(`${passed ? 'PASS' : 'FAIL'} | ${label}${detail ? ` | ${detail}` : ''}`);
};

const expectEqual = (label, actualValue, expectedValue) => {
    reportCheck(
        actualValue === expectedValue,
        label,
        `expected=${JSON.stringify(expectedValue)} actual=${JSON.stringify(actualValue)}`
    );
};

const expectTrue = (label, actualValue) => {
    reportCheck(Boolean(actualValue), label, `actual=${JSON.stringify(actualValue)}`);
};

const expectFalse = (label, actualValue) => {
    reportCheck(!actualValue, label, `actual=${JSON.stringify(actualValue)}`);
};

const expectNotIncludes = (label, text, forbidden) => {
    const value = String(text);
    reportCheck(!value.includes(forbidden), label, `forbidden=${JSON.stringify(forbidden)}`);
};

const refreshModulePath = path.join(projectRoot, 'src/main/proxy-ip-refresh.js');
const batchImportModulePath = path.join(projectRoot, 'src/renderer/src/utils/profileBatchImport.js');
const proxyRefresh = require(refreshModulePath);
const batchImport = await import(pathToFileURL(batchImportModulePath).href);

const {
    refreshProxyIp,
    validateChangeIpUrl,
    normalizeChangeIpUrl,
    isDisallowedHostname,
    isDisallowedIpAddress,
    readLimitedResponseText,
    MAXIMUM_RESPONSE_BYTES
} = proxyRefresh;

const {
    parseBatchImportText,
    parseDelimitedRows,
    analyzeCookieCell,
    summarizeProxyForPreview,
    validateChangeIpUrlForImport,
    buildImportPayload,
    buildBatchImportTemplateCsv,
    formatImportIssue,
    BATCH_IMPORT_COLUMNS
} = batchImport;

const captureIssueCode = (callback) => {
    try {
        callback();
        return '';
    } catch (error) {
        return error?.issue?.code || 'unexpected';
    }
};

expectEqual('validate accepts https change URL', validateChangeIpUrl('https://api.example.com/change?token=abc').valid, true);
expectEqual('validate accepts http change URL', validateChangeIpUrl('http://api.example.com/change').valid, true);
expectEqual('validate rejects ftp protocol', validateChangeIpUrl('ftp://api.example.com/change').reasonCode, 'invalid_protocol');
expectEqual('validate rejects file protocol', validateChangeIpUrl('file:///etc/passwd').reasonCode, 'invalid_protocol');
expectEqual('validate rejects empty URL', validateChangeIpUrl('').reasonCode, 'invalid_url');
expectEqual('validate rejects malformed URL', validateChangeIpUrl('not a url').reasonCode, 'invalid_url');
expectEqual('validate rejects overlong URL', validateChangeIpUrl(`https://api.example.com/${'a'.repeat(5000)}`).reasonCode, 'url_too_long');
expectEqual('validate rejects embedded credentials host is not leaked', validateChangeIpUrl('http://user:pass@localhost/change').reasonCode, 'blocked_address');

const blockedHosts = [
    'http://localhost/change',
    'http://app.localhost/change',
    'http://127.0.0.1/change',
    'http://127.10.20.30/change',
    'http://0.0.0.0/change',
    'http://10.0.0.1/change',
    'http://172.16.0.1/change',
    'http://172.31.255.254/change',
    'http://192.168.1.1/change',
    'http://169.254.169.254/latest/meta-data',
    'http://100.64.0.1/change',
    'http://[::1]/change',
    'http://[fc00::1]/change',
    'http://[fd12:3456::1]/change',
    'http://[fe80::1]/change',
    'http://[::ffff:127.0.0.1]/change',
    'http://[::ffff:10.0.0.1]/change',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://printer.local/change',
    'http://intranet/change'
];
blockedHosts.forEach((url) => {
    const validation = validateChangeIpUrl(url);
    expectEqual(`validate blocks SSRF target ${url}`, validation.reasonCode, 'blocked_address');
});
expectEqual('validate blocks numeric IPv4 alias', validateChangeIpUrl('http://2130706433/change').reasonCode, 'blocked_address');
expectEqual('validate allows public IPv4', validateChangeIpUrl('http://93.184.216.34/change').valid, true);
expectEqual('isDisallowedHostname flags localhost', isDisallowedHostname('localhost'), true);
expectEqual('isDisallowedIpAddress flags IPv6 loopback', isDisallowedIpAddress('::1'), true);
expectEqual('isDisallowedIpAddress allows public IPv4', isDisallowedIpAddress('8.8.8.8'), false);

const normalizedValid = normalizeChangeIpUrl(' https://api.example.com/change?token=abc ');
expectEqual('normalizeChangeIpUrl returns href', normalizedValid.valid, true);
expectEqual('normalizeChangeIpUrl keeps query for storage', normalizedValid.value, 'https://api.example.com/change?token=abc');
expectEqual('normalizeChangeIpUrl rejects localhost', normalizeChangeIpUrl('http://localhost/change').valid, false);
expectEqual('normalizeChangeIpUrl keeps empty value', normalizeChangeIpUrl('').value, '');

const internalSecretUrl = 'http://admin:supersecret@rebind.example.com/change?token=SECRET_TOKEN&key=SECRET_KEY';
const blockedLookupResult = await refreshProxyIp(internalSecretUrl, {
    lookupImpl: async () => [{ address: '10.0.0.8', family: 4 }],
    fetchImpl: async () => new Response('ok', { status: 200 })
});
expectEqual('refresh blocks hostname resolving to private IP', blockedLookupResult.ok, false);
expectEqual('refresh reports blocked_address for private DNS result', blockedLookupResult.reasonCode, 'blocked_address');
expectEqual('refresh keeps host only for private DNS block', blockedLookupResult.host, 'rebind.example.com');
expectNotIncludes('private DNS block message hides token', blockedLookupResult.message, 'SECRET_TOKEN');
expectNotIncludes('private DNS block message hides key', blockedLookupResult.message, 'SECRET_KEY');
expectNotIncludes('private DNS block message hides credentials', blockedLookupResult.message, 'supersecret');

const dnsFailureResult = await refreshProxyIp(internalSecretUrl, {
    lookupImpl: async () => { throw new Error('ENOTFOUND'); },
    fetchImpl: async () => new Response('ok', { status: 200 })
});
expectEqual('refresh reports dns_failed on lookup error', dnsFailureResult.reasonCode, 'dns_failed');
expectNotIncludes('DNS failure message hides query token', dnsFailureResult.message, 'SECRET_TOKEN');

const publicSuccessResult = await refreshProxyIp(internalSecretUrl, {
    lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async () => new Response('rotated', { status: 200 })
});
expectEqual('refresh allows public resolved host', publicSuccessResult.ok, true);
expectEqual('refresh reports HTTP status on success', publicSuccessResult.status, 200);
expectEqual('refresh keeps host only on success', publicSuccessResult.host, 'rebind.example.com');
expectNotIncludes('success message hides basic auth password', publicSuccessResult.message, 'supersecret');
expectNotIncludes('success message hides basic auth username', publicSuccessResult.message, 'admin');
expectNotIncludes('success message hides query token', publicSuccessResult.message, 'SECRET_TOKEN');
expectNotIncludes('success message hides query key', publicSuccessResult.message, 'SECRET_KEY');
expectNotIncludes('success result hides raw query token', JSON.stringify(publicSuccessResult), 'SECRET_TOKEN');

const networkFailureResult = await refreshProxyIp('https://api.example.com/change?token=SECRET_TOKEN', {
    lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async () => { throw new Error('request failed for https://api.example.com/change?token=SECRET_TOKEN'); }
});
expectEqual('refresh reports network_error on fetch rejection', networkFailureResult.reasonCode, 'network_error');
expectNotIncludes('network error message hides raw fetch error token', networkFailureResult.message, 'SECRET_TOKEN');

const timeoutMockResult = await refreshProxyIp('https://api.example.com/change?token=SECRET_TOKEN', {
    timeoutMs: 30,
    lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
        });
    })
});
expectEqual('refresh reports timeout when request aborts', timeoutMockResult.reasonCode, 'timeout');
expectNotIncludes('timeout message hides token', timeoutMockResult.message, 'SECRET_TOKEN');

const limitedStreamText = await readLimitedResponseText(new Response('x'.repeat(5000), { status: 200 }), 2048);
expectEqual('response reader truncates to configured byte limit', limitedStreamText.length, 2048);
expectEqual('response reader default limit constant is 2KB', MAXIMUM_RESPONSE_BYTES, 2048);
const limitedArrayBufferText = await readLimitedResponseText({ arrayBuffer: async () => Buffer.from('y'.repeat(4096)) }, 2048);
expectEqual('response arrayBuffer path truncates to limit', limitedArrayBufferText.length, 2048);

const server = http.createServer((request, response) => {
    if (request.url.startsWith('/ok')) {
        response.writeHead(200, { 'Content-Type': 'text/plain' });
        response.end('rotated');
        return;
    }
    if (request.url.startsWith('/fail')) {
        response.writeHead(500, { 'Content-Type': 'text/plain' });
        response.end('FAIL SECRET_TOKEN');
        return;
    }
    if (request.url.startsWith('/redirect')) {
        response.writeHead(302, { Location: 'http://127.0.0.1:1/change' });
        response.end('');
        return;
    }
    if (request.url.startsWith('/slow')) return;
    response.writeHead(404);
    response.end('not found');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const localPort = server.address().port;
const localBase = `http://127.0.0.1:${localPort}`;

try {
    const localOkResult = await refreshProxyIp(`${localBase}/ok?token=SECRET_TOKEN`, {
        fetchImpl: (input, init) => fetch(input, init),
        allowPrivateNetwork: true,
        timeoutMs: 2000
    });
    expectEqual('local mock refresh succeeds', localOkResult.ok, true);
    expectEqual('local mock refresh reports 200', localOkResult.status, 200);
    expectEqual('local mock refresh reports host', localOkResult.host, '127.0.0.1');
    expectNotIncludes('local mock success hides query token', JSON.stringify(localOkResult), 'SECRET_TOKEN');

    const localFailResult = await refreshProxyIp(`${localBase}/fail?token=SECRET_TOKEN`, {
        fetchImpl: (input, init) => fetch(input, init),
        allowPrivateNetwork: true,
        timeoutMs: 2000
    });
    expectEqual('local mock failure returns ok false', localFailResult.ok, false);
    expectEqual('local mock failure reports http_status', localFailResult.reasonCode, 'http_status');
    expectEqual('local mock failure reports 500', localFailResult.status, 500);
    expectNotIncludes('local mock failure hides response body token', JSON.stringify(localFailResult), 'SECRET_TOKEN');

    const localRedirectResult = await refreshProxyIp(`${localBase}/redirect`, {
        fetchImpl: (input, init) => fetch(input, init),
        allowPrivateNetwork: true,
        timeoutMs: 2000
    });
    expectEqual('local redirect is blocked', localRedirectResult.ok, false);
    expectEqual('local redirect reason is redirect_blocked', localRedirectResult.reasonCode, 'redirect_blocked');
    expectEqual('local redirect keeps status', localRedirectResult.status, 302);

    const localTimeoutResult = await refreshProxyIp(`${localBase}/slow?token=SECRET_TOKEN`, {
        fetchImpl: (input, init) => fetch(input, init),
        allowPrivateNetwork: true,
        timeoutMs: 80
    });
    expectEqual('local slow endpoint times out', localTimeoutResult.reasonCode, 'timeout');
    expectNotIncludes('local timeout hides token', localTimeoutResult.message, 'SECRET_TOKEN');
} finally {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
}

expectEqual('BATCH_IMPORT_COLUMNS matches template header', BATCH_IMPORT_COLUMNS.join(','), 'name,proxy,cookies,startupUrls,tags,remark,changeIpUrl');
expectEqual('template first line is standard header', buildBatchImportTemplateCsv().split('\n')[0], 'name,proxy,cookies,startupUrls,tags,remark,changeIpUrl');
const templateParsed = parseBatchImportText(buildBatchImportTemplateCsv());
expectEqual('template has one sample row', templateParsed.totalRows, 1);
expectEqual('template sample row parses as valid', templateParsed.validCount, 1);
expectEqual('template sample row name', templateParsed.rows[0].data.name, 'Example-US');
expectEqual('template sample row cookie count', templateParsed.rows[0].preview.cookieCount, 1);
expectEqual('template sample row has two startup URLs', templateParsed.rows[0].data.startupUrls.length, 2);
expectEqual('template sample row tags parsed', templateParsed.rows[0].data.tags.join('|'), 'clientA|US');
expectNotIncludes('template sample proxy summary hides password', templateParsed.rows[0].preview.proxySummary, 'password');
expectNotIncludes('template sample preview hides change IP token', JSON.stringify(templateParsed.rows[0].preview), 'YOUR_TOKEN');

const quotedCsv = [
    'name,proxy,cookies,startupUrls,tags,remark,changeIpUrl',
    '"Shop, EU",socks5://user:secretpass@1.2.3.4:1080,"[{""name"":""sid"",""value"":""abc"",""domain"":"".example.com""}]",https://example.com|https://www.example.com,"clientA, US",Remark A,https://change.example.com/api?token=SECRET_TOKEN',
    ''
].join('\n');
const quotedParsed = parseBatchImportText(quotedCsv);
expectEqual('quoted CSV detects header', quotedParsed.headerDetected, true);
expectEqual('quoted CSV delimiter is comma', quotedParsed.delimiter, ',');
expectEqual('quoted CSV row count', quotedParsed.totalRows, 1);
expectEqual('quoted CSV row is valid', quotedParsed.rows[0].status, 'valid');
expectEqual('quoted CSV preserves comma inside name', quotedParsed.rows[0].data.name, 'Shop, EU');
expectEqual('quoted CSV parses JSON cookie with escaped quotes', quotedParsed.rows[0].preview.cookieCount, 1);
expectEqual('quoted CSV cookie format is json', quotedParsed.rows[0].data.cookieFormat, 'json');
expectEqual('quoted CSV tags split on comma', quotedParsed.rows[0].data.tags.join('|'), 'clientA|US');
expectEqual('quoted CSV record line number', quotedParsed.rows[0].lineNumber, 2);
expectTrue('quoted CSV preview marks change IP present', quotedParsed.rows[0].preview.hasChangeIpUrl);
expectEqual('quoted CSV preview shows change IP host only', quotedParsed.rows[0].preview.changeIpHost, 'change.example.com');
expectNotIncludes('quoted CSV preview hides proxy password', JSON.stringify(quotedParsed.rows[0].preview), 'secretpass');
expectNotIncludes('quoted CSV preview hides proxy username', JSON.stringify(quotedParsed.rows[0].preview), 'user');
expectNotIncludes('quoted CSV preview hides change IP token', JSON.stringify(quotedParsed.rows[0].preview), 'SECRET_TOKEN');
const quotedPayload = buildImportPayload(quotedParsed.rows[0]);
expectEqual('buildImportPayload sets proxyStr', quotedPayload.proxyStr, 'socks5://user:secretpass@1.2.3.4:1080');
expectEqual('buildImportPayload sets notes from remark', quotedPayload.notes, 'Remark A');
expectEqual('buildImportPayload sets changeIpUrl', quotedPayload.changeIpUrl, 'https://change.example.com/api?token=SECRET_TOKEN');
expectEqual('buildImportPayload sets autoRefreshIpOnLaunch false', quotedPayload.autoRefreshIpOnLaunch, false);
expectEqual('buildImportPayload sets startupUrls', quotedPayload.startupUrls.join('|'), 'https://example.com/|https://www.example.com/');

const tsvText = [
    'name\tproxy\tcookies\tstartupUrls\ttags\tremark\tchangeIpUrl',
    'Tsv-Env\thttp://1.2.3.4:8080\t"example.com\tFALSE\t/\tFALSE\t0\tsid\tv1"\thttps://example.com\ttag1\tNote\t'
].join('\n');
const tsvParsed = parseBatchImportText(tsvText);
expectEqual('TSV delimiter detected as tab', tsvParsed.delimiter, '\t');
expectEqual('TSV row is valid', tsvParsed.rows[0].status, 'valid');
expectEqual('TSV name parsed', tsvParsed.rows[0].data.name, 'Tsv-Env');
expectEqual('TSV quoted Netscape cookie parsed', tsvParsed.rows[0].preview.cookieCount, 1);
expectEqual('TSV cookie format is netscape', tsvParsed.rows[0].data.cookieFormat, 'netscape');
expectEqual('TSV remark parsed', tsvParsed.rows[0].data.remark, 'Note');

const headerCookieRow = [
    'name,proxy,cookies,startupUrls,tags,remark,changeIpUrl',
    'Header-Cookie,http://1.2.3.4:8080,Cookie: a=1; b=2,https://example.com,web,,',
    'Header-Missing-Url,http://1.2.3.4:8080,a=1; b=2,,, ,'
].join('\n');
const headerCookieParsed = parseBatchImportText(headerCookieRow);
expectEqual('header cookie row is valid', headerCookieParsed.rows[0].status, 'valid');
expectEqual('header cookie count parsed', headerCookieParsed.rows[0].preview.cookieCount, 2);
expectEqual('header cookie format is header', headerCookieParsed.rows[0].data.cookieFormat, 'header');
expectEqual('header cookie without startup URL is invalid', headerCookieParsed.rows[1].status, 'error');
expectEqual('header cookie without startup URL reports reason', headerCookieParsed.rows[1].errors[0].code, 'cookieHeaderDefaultUrl');

const malformedRowsText = [
    'name,proxy,cookies,startupUrls,tags,remark,changeIpUrl',
    '',
    'Bad-Json,http://1.2.3.4:8080,"[{bad",https://example.com,,,',
    'Bad-Header,http://1.2.3.4:8080,abc,https://example.com,,,',
    'Header-No-Url,http://1.2.3.4:8080,a=1,,, ,',
    'Bad-Netscape,http://1.2.3.4:8080,"only\tthree\tcols",https://example.com,,,',
    'Bad-Change,http://1.2.3.4:8080,,https://example.com,,,http://127.0.0.1/change?token=x',
    'Bad-Private-Change,http://1.2.3.4:8080,,https://example.com,,,http://10.0.0.5/change?token=x',
    'Bad-Startup,http://1.2.3.4:8080,,not-a-url,,,',
    ',http://1.2.3.4:8080,,https://example.com,,,',
    'Bad-Proxy,http://bad proxy,https://example.com,,, ,',
    'Bad-Ftp-Change,http://1.2.3.4:8080,,https://example.com,,,ftp://change.example.com/api'
].join('\n');
const malformedParsed = parseBatchImportText(malformedRowsText);
expectEqual('malformed file keeps all 10 data rows', malformedParsed.totalRows, 10);
expectEqual('malformed file has zero valid rows', malformedParsed.validCount, 0);
expectEqual('malformed file counts 10 invalid rows', malformedParsed.invalidCount, 10);
const malformedByLine = new Map(malformedParsed.rows.map((row) => [row.lineNumber, row]));
expectEqual('blank line ignored and first data row stays line 3', malformedByLine.get(3)?.data.name, 'Bad-Json');
expectEqual('malformed JSON cookie reports parse reason', malformedByLine.get(3)?.errors[0].code, 'cookieJsonParse');
expectEqual('malformed header cookie reports pair reason', malformedByLine.get(4)?.errors[0].code, 'cookieHeaderPair');
expectEqual('header cookie without URL reports reason at line 5', malformedByLine.get(5)?.errors[0].code, 'cookieHeaderDefaultUrl');
expectEqual('malformed Netscape cookie reports reason at line 6', malformedByLine.get(6)?.errors[0].code, 'cookieNetscape');
expectEqual('loopback change IP reports blocked at line 7', malformedByLine.get(7)?.errors[0].code, 'changeIpBlocked');
expectEqual('private change IP reports blocked at line 8', malformedByLine.get(8)?.errors[0].code, 'changeIpBlocked');
expectEqual('invalid startup URL reports reason at line 9', malformedByLine.get(9)?.errors[0].code, 'startupUrlInvalid');
expectEqual('missing name reports reason at line 10', malformedByLine.get(10)?.errors[0].code, 'nameRequired');
expectEqual('invalid proxy reports reason at line 11', malformedByLine.get(11)?.errors[0].code, 'proxyInvalid');
expectEqual('ftp change IP reports invalid reason at line 12', malformedByLine.get(12)?.errors[0].code, 'changeIpInvalid');

const jsonIssues = {
    array: captureIssueCode(() => analyzeCookieCell('{}')),
    item: captureIssueCode(() => analyzeCookieCell('[1]')),
    name: captureIssueCode(() => analyzeCookieCell('[{"value":"x","domain":".example.com"}]')),
    domain: captureIssueCode(() => analyzeCookieCell('[{"name":"sid","value":"x"}]')),
    headerPair: captureIssueCode(() => analyzeCookieCell('a=1; badsegment', 'https://example.com')),
    headerDefault: captureIssueCode(() => analyzeCookieCell('a=1', '')),
    netscape: captureIssueCode(() => analyzeCookieCell('example.com\tFALSE\t/', 'https://example.com')),
    jsonParse: captureIssueCode(() => analyzeCookieCell('[{bad'))
};
expectEqual('cookie JSON object without cookies reports array issue', jsonIssues.array, 'cookieJsonArray');
expectEqual('cookie JSON primitive item reports item issue', jsonIssues.item, 'cookieJsonItem');
expectEqual('cookie JSON missing name reports name issue', jsonIssues.name, 'cookieJsonName');
expectEqual('cookie JSON missing domain reports domain issue', jsonIssues.domain, 'cookieJsonDomain');
expectEqual('header cookie malformed segment reports pair issue', jsonIssues.headerPair, 'cookieHeaderPair');
expectEqual('header cookie missing default URL reports default issue', jsonIssues.headerDefault, 'cookieHeaderDefaultUrl');
expectEqual('short Netscape line reports netscape issue', jsonIssues.netscape, 'cookieNetscape');
expectEqual('broken cookie JSON reports parse issue', jsonIssues.jsonParse, 'cookieJsonParse');

const netscapeCell = '# Netscape HTTP Cookie File\n#HttpOnly_.example.com\tTRUE\t/\tTRUE\t0\tsid\tv1\n';
const netscapeParsed = analyzeCookieCell(netscapeCell, 'https://example.com');
expectEqual('Netscape cookie parser accepts HttpOnly line', netscapeParsed.count, 1);
expectEqual('Netscape cookie parser reports format', netscapeParsed.format, 'netscape');

const headerlessParsed = parseBatchImportText('Headerless,http://1.2.3.4:8080,,https://example.com,,,');
expectEqual('headerless input has headerDetected false', headerlessParsed.headerDetected, false);
expectEqual('headerless input maps template order', headerlessParsed.rows[0].data.name, 'Headerless');
expectEqual('headerless input row is valid', headerlessParsed.rows[0].status, 'valid');

expectEqual('proxy summary masks socks credentials', summarizeProxyForPreview('socks5://user:secretpass@1.2.3.4:1080'), 'socks5://1.2.3.4:1080 (auth hidden)');
expectEqual('proxy summary returns Unset for empty proxy', summarizeProxyForPreview(''), 'Unset');
expectEqual('proxy summary returns Direct for explicit direct marker', summarizeProxyForPreview('direct'), 'Direct');
expectNotIncludes('proxy summary hides vmess payload', summarizeProxyForPreview('vmess://eyJhZGQiOiJzZWNyZXQifQ=='), 'eyJhZGQiOiJzZWNyZXQifQ==');
expectEqual('proxy summary masks bare userinfo', summarizeProxyForPreview('user:secretpass@proxy.example.com:1080'), 'proxy.example.com:1080');
expectNotIncludes('proxy summary bare masks password', summarizeProxyForPreview('user:secretpass@proxy.example.com:1080'), 'secretpass');

expectEqual('import change IP validator blocks IPv6 mapped loopback', validateChangeIpUrlForImport('http://[::ffff:127.0.0.1]/change').code, 'changeIpBlocked');
expectEqual('import change IP validator blocks fe80', validateChangeIpUrlForImport('http://[fe80::1]/change').code, 'changeIpBlocked');
expectEqual('import change IP validator accepts public URL', validateChangeIpUrlForImport('https://change.example.com/api').valid, true);

expectEqual(
    'formatImportIssue translates key and replaces params',
    formatImportIssue({ code: 'startupUrlInvalid', params: { index: 2 } }, (key) => (key === 'batchImportErrorStartupUrlInvalid' ? 'URL #{index}' : key)),
    'URL #2'
);
expectEqual(
    'formatImportIssue falls back to default message',
    formatImportIssue({ code: 'cookieHeaderPair', params: { segment: 2 } }, null),
    'Header cookie segment #2 is malformed'
);

const requiredFiles = [
    'src/main/proxy-ip-refresh.js',
    'src/renderer/src/utils/profileBatchImport.js',
    'src/renderer/src/components/BatchImportProfilesModal.vue',
    'src/renderer/src/components/CreateProfileModal.vue',
    'src/renderer/src/components/EditProfileModal.vue',
    'electron.vite.config.js',
    'src/main/index.js',
    'src/preload/index.js',
    'src/renderer/i18n.js',
    'src/renderer/locales/zh-CN.js',
    'scripts/verify-batch-import-ip-refresh.mjs'
];
const bomViolations = [];
const commentViolations = [];
const commentCheckedFiles = [
    'src/main/proxy-ip-refresh.js',
    'src/renderer/src/utils/profileBatchImport.js',
    'src/renderer/src/components/BatchImportProfilesModal.vue',
    'src/renderer/src/components/CreateProfileModal.vue',
    'src/renderer/src/components/EditProfileModal.vue',
    'src/renderer/i18n.js',
    'scripts/verify-batch-import-ip-refresh.mjs'
];
requiredFiles.forEach((relativePath) => {
    const absolutePath = path.join(projectRoot, relativePath);
    expectTrue(`required file exists ${relativePath}`, fs.existsSync(absolutePath));
    if (!fs.existsSync(absolutePath)) return;
    const buffer = fs.readFileSync(absolutePath);
    if (buffer.length >= 3 && buffer[0] === 0xEF && buffer[1] === 0xBB && buffer[2] === 0xBF) {
        bomViolations.push(relativePath);
    }
});
expectEqual('changed files have no BOM', bomViolations.join(','), '');
commentCheckedFiles.forEach((relativePath) => {
    const absolutePath = path.join(projectRoot, relativePath);
    if (!fs.existsSync(absolutePath)) return;
    const source = fs.readFileSync(absolutePath, 'utf8');
    const blockStartToken = '/' + '*';
    const blockEndToken = '*' + '/';
    const markupStartToken = '<' + '!--';
    if (source.includes(blockStartToken) || source.includes(blockEndToken) || source.includes(markupStartToken)) {
        commentViolations.push(`${relativePath}:block`);
    }
    source.split(/\r?\n/).forEach((line, index) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || /\s\/\/\s/.test(line) || /;\s*\/\//.test(line)) {
            commentViolations.push(`${relativePath}:${index + 1}`);
        }
    });
});
expectEqual('new and edited components have zero comments', commentViolations.join(','), '');

const zhSource = fs.readFileSync(path.join(projectRoot, 'src/renderer/locales/zh-CN.js'), 'utf8');
const enSource = fs.readFileSync(path.join(projectRoot, 'src/renderer/i18n.js'), 'utf8');
const zhTail = zhSource.slice(zhSource.indexOf('batchImportTitle:'));
expectFalse('appended Chinese locale block has no block comments', zhTail.includes('/' + '*') || zhTail.includes('*' + '/') || zhTail.includes('<' + '!--'));
const extractKeys = (sourceText) => {
    const keys = new Set();
    sourceText.split(/\r?\n/).forEach((line) => {
        const match = line.match(/^\s{4}([A-Za-z0-9_]+):/);
        if (match) keys.add(match[1]);
    });
    return keys;
};
const enKeys = extractKeys(enSource);
const zhKeys = extractKeys(zhSource);
const missingInChinese = [...enKeys].filter((key) => !zhKeys.has(key));
const missingInEnglish = [...zhKeys].filter((key) => !enKeys.has(key));
expectEqual('i18n has no keys missing in Chinese locale', missingInChinese.join(','), '');
expectEqual('i18n has no keys missing in English locale', missingInEnglish.join(','), '');
expectEqual('i18n key counts stay symmetric', enKeys.size, zhKeys.size);
const newPrefixedEnKeys = [...enKeys].filter((key) => key.startsWith('batchImport') || key.startsWith('ipRefresh'));
const newPrefixedZhKeys = [...zhKeys].filter((key) => key.startsWith('batchImport') || key.startsWith('ipRefresh'));
expectTrue('new i18n key groups are present', newPrefixedEnKeys.length >= 60);
expectEqual('new i18n key sets are symmetric', [...newPrefixedEnKeys].sort().join(','), [...newPrefixedZhKeys].sort().join(','));

const referenceFiles = [
    'src/renderer/src/components/CreateProfileModal.vue',
    'src/renderer/src/components/EditProfileModal.vue',
    'src/renderer/src/components/BatchImportProfilesModal.vue',
    'src/renderer/src/utils/profileBatchImport.js'
];
const referencedKeys = new Set();
referenceFiles.forEach((relativePath) => {
    const source = fs.readFileSync(path.join(projectRoot, relativePath), 'utf8');
    const matches = source.match(/['"`]((?:batchImport|ipRefresh)[A-Za-z0-9_]+)['"`]/g) || [];
    matches.forEach((token) => referencedKeys.add(token.slice(1, -1)));
});
const missingReferencedKeys = [...referencedKeys].filter((key) => !enKeys.has(key) || !zhKeys.has(key));
expectEqual('all referenced batchImport and ipRefresh keys exist in both locales', missingReferencedKeys.join(','), '');

const mainSource = fs.readFileSync(path.join(projectRoot, 'src/main/index.js'), 'utf8');
const preloadSource = fs.readFileSync(path.join(projectRoot, 'src/preload/index.js'), 'utf8');
const viteConfigSource = fs.readFileSync(path.join(projectRoot, 'electron.vite.config.js'), 'utf8');
const createSource = fs.readFileSync(path.join(projectRoot, 'src/renderer/src/components/CreateProfileModal.vue'), 'utf8');
const editSource = fs.readFileSync(path.join(projectRoot, 'src/renderer/src/components/EditProfileModal.vue'), 'utf8');
const modalSource = fs.readFileSync(path.join(projectRoot, 'src/renderer/src/components/BatchImportProfilesModal.vue'), 'utf8');
expectTrue('electron-vite registers proxy-ip-refresh input', viteConfigSource.includes("'proxy-ip-refresh': resolve(__dirname, 'src/main/proxy-ip-refresh.js')"));
expectTrue('main requires proxy-ip-refresh module', mainSource.includes("require('./proxy-ip-refresh')"));
expectTrue('main registers refresh-proxy-ip IPC handler', mainSource.includes("ipcMain.handle('refresh-proxy-ip'"));
expectTrue('main saves changeIpUrl and autoRefreshIpOnLaunch in profile builder', mainSource.includes('changeIpUrl: resolveProfileChangeIpUrl') && mainSource.includes('autoRefreshIpOnLaunch:'));
expectTrue('main refreshes proxy IP before launch when enabled', mainSource.includes("profile.autoRefreshIpOnLaunch === true") && mainSource.includes('const refreshResult = await refreshProxyIp(profile.changeIpUrl'));
expectTrue('launch pre-refresh failure message is localized and sanitized', mainSource.includes('启动前自动刷新出口 IP 失败') && mainSource.includes('Automatic exit IP refresh failed'));
expectFalse('launch pre-refresh failure message does not interpolate raw changeIpUrl', mainSource.includes('（${profile.changeIpUrl}') || mainSource.includes('(${profile.changeIpUrl}'));
expectTrue('preload exposes refreshProxyIp method', preloadSource.includes('refreshProxyIp: (changeIpUrl) => ipcRenderer.invoke(\'refresh-proxy-ip\''));
expectTrue('CreateProfileModal includes change-ip-url field', createSource.includes('data-field="change-ip-url"'));
expectTrue('EditProfileModal includes change-ip-url field', editSource.includes('data-field="change-ip-url"'));
expectTrue('CreateProfileModal includes refresh action button', createSource.includes('data-action="refresh-proxy-ip"') && createSource.includes('handleRefreshProxyIp'));
expectTrue('EditProfileModal includes refresh action button', editSource.includes('data-action="refresh-proxy-ip"') && editSource.includes('handleRefreshProxyIp'));
expectTrue('both modals hide change IP controls in direct mode', createSource.includes('v-if="proxyMode !== \'direct\'" class="form-field change-ip-field"') && editSource.includes('v-if="proxyMode !== \'direct\' && proxyMode !== \'managed\' && proxyMode !== \'unset\'" class="form-field change-ip-field"'));
expectTrue('both modals include auto refresh checkbox', createSource.includes('v-model="autoRefreshIpOnLaunch"') && editSource.includes('v-model="autoRefreshIpOnLaunch"'));
expectTrue('batch import modal uses parseBatchImportText', modalSource.includes('parseBatchImportText'));
expectTrue('batch import modal uses cloudGuard quota resolution', modalSource.includes('resolveQuotaPrompt') && modalSource.includes('PROFILE_LIMIT_EXCEEDED'));
expectTrue('batch import modal imports cookies through existing service', modalSource.includes('profileService.importCookies'));
expectTrue('batch import modal provides CSV template download', modalSource.includes('buildBatchImportTemplateCsv') && modalSource.includes('batch-import-template.csv'));
expectTrue('batch import preview table shows proxy summary and cookie count', modalSource.includes('displayProxySummary(row)') && modalSource.includes('row.preview.cookieCount'));

console.log(`SUMMARY | checks=${checkCount} passed=${checkCount - failureCount} failed=${failureCount}`);
if (failureCount > 0) process.exitCode = 1;
