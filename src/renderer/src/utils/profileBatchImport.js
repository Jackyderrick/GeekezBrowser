export const BATCH_IMPORT_COLUMNS = ['name', 'proxy', 'cookies', 'startupUrls', 'tags', 'remark', 'changeIpUrl'];

const HEADER_ALIASES = {
    name: ['name', 'profilename', '名称', '环境名称', '环境名'],
    proxy: ['proxy', 'proxyurl', 'proxystr', '代理', '代理链接', '代理地址'],
    cookies: ['cookies', 'cookie', 'cookie字符串', 'cookie内容'],
    startupUrls: ['startupurls', 'startupurl', 'urls', 'url', '启动网址', '网址', '启动链接'],
    tags: ['tags', 'tag', '标签'],
    remark: ['remark', 'remarks', 'notes', 'note', '备注', '说明'],
    changeIpUrl: ['changeipurl', 'changeip', 'iprefreshurl', '换ip链接', '换ipurl', '动态换ip链接', '动态换ipurl']
};

const ISSUE_KEY_MAP = {
    nameRequired: 'batchImportErrorNameRequired',
    nameTooLong: 'batchImportErrorNameTooLong',
    proxyInvalid: 'batchImportErrorProxyInvalid',
    startupUrlInvalid: 'batchImportErrorStartupUrlInvalid',
    cookieJsonParse: 'batchImportErrorCookieJsonParse',
    cookieJsonArray: 'batchImportErrorCookieJsonArray',
    cookieJsonItem: 'batchImportErrorCookieJsonItem',
    cookieJsonName: 'batchImportErrorCookieJsonName',
    cookieJsonDomain: 'batchImportErrorCookieJsonDomain',
    cookieNetscape: 'batchImportErrorCookieNetscape',
    cookieHeaderDefaultUrl: 'batchImportErrorCookieHeaderDefaultUrl',
    cookieHeaderPair: 'batchImportErrorCookieHeaderPair',
    cookieInvalid: 'batchImportErrorCookieInvalid',
    changeIpInvalid: 'batchImportErrorChangeIpInvalid',
    changeIpTooLong: 'batchImportErrorChangeIpTooLong',
    changeIpBlocked: 'batchImportErrorChangeIpBlocked',
    duplicateName: 'batchImportWarningDuplicateName'
};

const DEFAULT_ISSUE_MESSAGES = {
    nameRequired: 'Environment name is required',
    nameTooLong: 'Environment name is too long',
    proxyInvalid: 'Proxy format is invalid',
    startupUrlInvalid: 'Startup URL #{index} must be a valid http or https URL',
    cookieJsonParse: 'Cookie JSON cannot be parsed',
    cookieJsonArray: 'Cookie JSON must be an array or an object with a cookies array',
    cookieJsonItem: 'Cookie JSON item #{index} is not a valid object',
    cookieJsonName: 'Cookie JSON item #{index} is missing a valid name',
    cookieJsonDomain: 'Cookie JSON item #{index} is missing a valid domain or url',
    cookieNetscape: 'Netscape cookie format is invalid near line {line}',
    cookieHeaderDefaultUrl: 'Header cookie format requires a valid https startup URL',
    cookieHeaderPair: 'Header cookie segment #{segment} is malformed',
    cookieInvalid: 'Cookie content is invalid',
    changeIpInvalid: 'Change IP URL must be a valid http or https URL',
    changeIpTooLong: 'Change IP URL is too long',
    changeIpBlocked: 'Change IP URL points to a local or private address',
    duplicateName: 'Environment name is duplicated in this file'
};

const PRIVATE_IPV4_PREFIXES = [
    [0, 0, 0, 0, 8],
    [10, 0, 0, 0, 8],
    [100, 64, 0, 0, 10],
    [127, 0, 0, 0, 8],
    [169, 254, 0, 0, 16],
    [172, 16, 0, 0, 12],
    [192, 0, 0, 0, 24],
    [192, 168, 0, 0, 16],
    [198, 18, 0, 0, 15],
    [224, 0, 0, 0, 4],
    [240, 0, 0, 0, 4]
];

function normalizeHeaderToken(value) {
    return String(value === undefined || value === null ? '' : value)
        .replace(/^\uFEFF/, '')
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, '');
}

function resolveHeaderColumn(value) {
    const token = normalizeHeaderToken(value);
    if (!token) return '';
    for (const column of BATCH_IMPORT_COLUMNS) {
        if (HEADER_ALIASES[column].includes(token)) return column;
    }
    return '';
}

function detectDelimiter(text) {
    const sampleLines = String(text || '').split(/\r?\n/).filter((line) => line.trim().length > 0).slice(0, 5);
    let tabCount = 0;
    let commaCount = 0;
    for (const line of sampleLines) {
        let inQuotes = false;
        for (let index = 0; index < line.length; index += 1) {
            const character = line[index];
            if (character === '"') {
                if (inQuotes && line[index + 1] === '"') {
                    index += 1;
                    continue;
                }
                inQuotes = !inQuotes;
                continue;
            }
            if (inQuotes) continue;
            if (character === '\t') tabCount += 1;
            if (character === ',') commaCount += 1;
        }
    }
    if (tabCount > 0 && tabCount >= commaCount) return '\t';
    return ',';
}

export function parseDelimitedRows(rawText, delimiter = ',') {
    const text = String(rawText || '');
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    let lineNumber = 1;
    let recordStartLine = 1;
    let index = 0;

    const pushRecord = () => {
        row.push(field);
        field = '';
        const hasContent = row.some((cell) => String(cell).trim().length > 0);
        if (hasContent) rows.push({ line: recordStartLine, cells: row });
        row = [];
    };

    while (index < text.length) {
        const character = text[index];
        if (inQuotes) {
            if (character === '"') {
                if (text[index + 1] === '"') {
                    field += '"';
                    index += 2;
                    continue;
                }
                inQuotes = false;
                index += 1;
                continue;
            }
            if (character === '\r') {
                if (text[index + 1] === '\n') {
                    field += '\r\n';
                    index += 2;
                } else {
                    field += '\r';
                    index += 1;
                }
                lineNumber += 1;
                continue;
            }
            if (character === '\n') {
                field += '\n';
                lineNumber += 1;
                index += 1;
                continue;
            }
            field += character;
            index += 1;
            continue;
        }

        if (character === '"' && field.length === 0) {
            inQuotes = true;
            index += 1;
            continue;
        }
        if (character === delimiter) {
            row.push(field);
            field = '';
            index += 1;
            continue;
        }
        if (character === '\r' || character === '\n') {
            pushRecord();
            if (character === '\r' && text[index + 1] === '\n') index += 2;
            else index += 1;
            lineNumber += 1;
            recordStartLine = lineNumber;
            continue;
        }
        field += character;
        index += 1;
    }

    if (field.length > 0 || row.length > 0) pushRecord();
    return rows;
}

function parseHttpUrl(value) {
    try {
        const parsed = new URL(String(value || '').trim());
        return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
    } catch {
        return null;
    }
}

function parseIpv4Octets(value) {
    const parts = String(value || '').split('.');
    if (parts.length !== 4) return null;
    const octets = [];
    for (const part of parts) {
        if (!/^\d{1,3}$/.test(part)) return null;
        const number = Number(part);
        if (number < 0 || number > 255) return null;
        octets.push(number);
    }
    return octets;
}

function isPrivateIpv4Text(value) {
    const octets = parseIpv4Octets(value);
    if (!octets) return false;
    const numeric = ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
    return PRIVATE_IPV4_PREFIXES.some(([a, b, c, d, bits]) => {
        const prefix = ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
        const mask = bits === 0 ? 0 : (0xFFFFFFFF << (32 - bits)) >>> 0;
        return (numeric & mask) === (prefix & mask);
    });
}

function isPrivateIpv6Text(value) {
    const address = String(value || '').trim().toLowerCase().replace(/^\[/, '').replace(/\]$/, '');
    if (!address.includes(':')) return false;
    if (address === '::' || address === '::1') return true;
    const firstGroup = address.split(':').find((part) => part.length > 0) || '';
    if (/^f[cd][0-9a-f]{0,2}$/.test(firstGroup)) return true;
    if (/^fe[89ab][0-9a-f]?$/i.test(firstGroup)) return true;
    if (firstGroup === 'ff' || /^ff[0-9a-f]{0,2}$/i.test(firstGroup)) return true;
    const mapped = address.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
    if (mapped) return isPrivateIpv4Text(mapped[1]);
    const mappedHex = address.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHex) {
        const high = parseInt(mappedHex[1], 16);
        const low = parseInt(mappedHex[2], 16);
        const converted = `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
        return isPrivateIpv4Text(converted);
    }
    return false;
}

export function validateChangeIpUrlForImport(rawUrl) {
    const text = String(rawUrl === undefined || rawUrl === null ? '' : rawUrl).trim();
    if (!text) return { valid: true, value: '', host: '' };
    if (text.length > 4096) return { valid: false, code: 'changeIpTooLong', host: '' };
    let parsed;
    try {
        parsed = new URL(text);
    } catch {
        return { valid: false, code: 'changeIpInvalid', host: '' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { valid: false, code: 'changeIpInvalid', host: '' };
    }
    const host = String(parsed.hostname || '').toLowerCase().replace(/^\[/, '').replace(/\]$/, '').replace(/\.$/, '');
    if (!host) return { valid: false, code: 'changeIpInvalid', host: '' };
    const blocked =
        host === 'localhost' ||
        host.endsWith('.localhost') ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        host.endsWith('.lan') ||
        host.endsWith('.home.arpa') ||
        isPrivateIpv4Text(host) ||
        isPrivateIpv6Text(host) ||
        (!host.includes('.') && !host.includes(':'));
    if (blocked) return { valid: false, code: 'changeIpBlocked', host };
    return { valid: true, value: parsed.href, host };
}

function createIssueError(code, params = {}) {
    const error = new Error(code);
    error.issue = { code, params };
    return error;
}

function parseJsonCookieCell(text) {
    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch {
        throw createIssueError('cookieJsonParse');
    }
    const items = Array.isArray(parsed)
        ? parsed
        : (parsed && typeof parsed === 'object' && Array.isArray(parsed.cookies) ? parsed.cookies : null);
    if (!items) throw createIssueError('cookieJsonArray');
    items.forEach((item, index) => {
        const itemNumber = index + 1;
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            throw createIssueError('cookieJsonItem', { index: itemNumber });
        }
        const name = String(item.name === undefined || item.name === null ? '' : item.name).trim();
        if (!name || name.length > 256) {
            throw createIssueError('cookieJsonName', { index: itemNumber });
        }
        if (!Object.prototype.hasOwnProperty.call(item, 'value')) {
            throw createIssueError('cookieJsonItem', { index: itemNumber });
        }
        const domain = String(item.domain === undefined || item.domain === null ? '' : item.domain).trim().replace(/^\./, '');
        let validHost = domain.length > 0 && /^[a-z0-9.-]+$/i.test(domain);
        if (!validHost && item.url) {
            try {
                const parsedUrl = new URL(String(item.url).trim());
                validHost = (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') && Boolean(parsedUrl.hostname);
            } catch {
                validHost = false;
            }
        }
        if (!validHost) throw createIssueError('cookieJsonDomain', { index: itemNumber });
    });
    return { format: 'json', cookies: items, count: items.length };
}

function parseNetscapeCookieCell(text) {
    const lines = text.split(/\r?\n/);
    let count = 0;
    lines.forEach((rawLine, index) => {
        const line = rawLine.trim();
        if (!line) return;
        const httpOnly = line.startsWith('#HttpOnly_');
        if (!httpOnly && line.startsWith('#')) return;
        const columns = (httpOnly ? line.slice('#HttpOnly_'.length) : line).split('\t');
        if (columns.length < 7) throw createIssueError('cookieNetscape', { line: index + 1 });
        const domain = columns[0].trim().replace(/^\./, '');
        const name = columns[5].trim();
        if (!domain || !/^[a-z0-9.-]+$/i.test(domain) || !name) {
            throw createIssueError('cookieNetscape', { line: index + 1 });
        }
        count += 1;
    });
    if (count === 0) throw createIssueError('cookieNetscape', { line: 1 });
    return { format: 'netscape', cookies: [], count };
}

function parseHeaderCookieCell(text, defaultUrl) {
    const targetUrl = parseHttpUrl(defaultUrl);
    if (!targetUrl) throw createIssueError('cookieHeaderDefaultUrl');
    const headerText = text.replace(/^\s*cookie\s*:/i, '').replace(/\r?\n/g, ' ');
    let count = 0;
    let segmentNumber = 0;
    for (const segment of headerText.split(';')) {
        const pair = segment.trim();
        if (!pair) continue;
        segmentNumber += 1;
        const separatorIndex = pair.indexOf('=');
        const name = separatorIndex > 0 ? pair.slice(0, separatorIndex).trim() : '';
        if (separatorIndex <= 0 || !name) {
            throw createIssueError('cookieHeaderPair', { segment: segmentNumber });
        }
        count += 1;
    }
    if (count === 0) throw createIssueError('cookieHeaderPair', { segment: 1 });
    return { format: 'header', cookies: [], count };
}

export function analyzeCookieCell(rawCookie, defaultUrl = '') {
    const text = String(rawCookie === undefined || rawCookie === null ? '' : rawCookie).trim();
    if (!text) return { format: 'none', cookies: [], count: 0 };
    if (text.startsWith('[') || text.startsWith('{')) return parseJsonCookieCell(text);
    if (text.includes('\t')) return parseNetscapeCookieCell(text);
    return parseHeaderCookieCell(text, defaultUrl);
}

export function summarizeProxyForPreview(proxyStr) {
    const raw = String(proxyStr === undefined || proxyStr === null ? '' : proxyStr).trim();
    if (!raw) return 'Direct';
    const lower = raw.toLowerCase();
    if (lower === 'direct' || lower === 'direct://') return 'Direct';
    const schemeMatch = raw.match(/^([a-z][a-z0-9+.-]*):\/\//i);
    if (schemeMatch) {
        const scheme = schemeMatch[1].toLowerCase();
        const parsed = parseHttpUrl(raw);
        if (scheme === 'http' || scheme === 'https' || scheme === 'socks' || scheme === 'socks4' || scheme === 'socks5') {
            const urlCandidate = parsed || (() => {
                try {
                    return new URL(raw);
                } catch {
                    return null;
                }
            })();
            if (!urlCandidate) return `${scheme}://(hidden)`;
            const hostPort = urlCandidate.port ? `${urlCandidate.hostname}:${urlCandidate.port}` : urlCandidate.hostname;
            const hadAuth = Boolean(urlCandidate.username || urlCandidate.password);
            return `${scheme}://${hostPort}${hadAuth ? ' (auth hidden)' : ''}`;
        }
        return `${scheme}://(hidden)`;
    }
    const withoutCredentials = raw.replace(/^.*@/, '');
    if (/^[^\s:]+:\d+$/.test(withoutCredentials)) return withoutCredentials;
    return '(hidden)';
}

function normalizeStartupUrlsField(rawValue) {
    const items = String(rawValue || '')
        .split(/\r?\n|[|;]/)
        .map((item) => item.trim())
        .filter(Boolean);
    const urls = [];
    const errors = [];
    const seen = new Set();
    items.forEach((item, index) => {
        const parsed = parseHttpUrl(item);
        if (!parsed) {
            errors.push({ code: 'startupUrlInvalid', params: { index: index + 1 } });
            return;
        }
        if (seen.has(parsed.href)) return;
        seen.add(parsed.href);
        urls.push(parsed.href);
    });
    return { urls, errors };
}

function normalizeTagsField(rawValue) {
    const tags = [];
    const seen = new Set();
    String(rawValue || '')
        .split(/[,，;；|]+/)
        .map((item) => item.trim())
        .filter(Boolean)
        .forEach((tag) => {
            if (seen.has(tag)) return;
            seen.add(tag);
            tags.push(tag);
        });
    return tags;
}

function buildImportRow(record, headerMap, seenNames) {
    const readField = (column) => {
        if (headerMap) {
            const cellIndex = headerMap[column];
            if (cellIndex === undefined) return '';
            return record.cells[cellIndex] === undefined ? '' : record.cells[cellIndex];
        }
        const columnIndex = BATCH_IMPORT_COLUMNS.indexOf(column);
        if (columnIndex < 0) return '';
        return record.cells[columnIndex] === undefined ? '' : record.cells[columnIndex];
    };

    const errors = [];
    const warnings = [];
    const name = String(readField('name') || '').trim();
    const proxyStr = String(readField('proxy') || '').trim();
    const cookiesRaw = String(readField('cookies') || '').trim();
    const remark = String(readField('remark') || '').trim();
    const changeIpUrlRaw = String(readField('changeIpUrl') || '').trim();

    if (!name) errors.push({ code: 'nameRequired', params: {} });
    if (name.length > 200) errors.push({ code: 'nameTooLong', params: {} });
    if (proxyStr && (/\s/.test(proxyStr) || proxyStr.length > 2048)) {
        errors.push({ code: 'proxyInvalid', params: {} });
    }

    const startupResult = normalizeStartupUrlsField(readField('startupUrls'));
    startupResult.errors.forEach((issue) => errors.push(issue));
    const startupUrls = startupResult.urls;

    let cookieInfo = { format: 'none', cookies: [], count: 0 };
    try {
        cookieInfo = analyzeCookieCell(cookiesRaw, startupUrls[0] || '');
    } catch (error) {
        errors.push(error?.issue || { code: 'cookieInvalid', params: {} });
        cookieInfo = { format: 'invalid', cookies: [], count: 0 };
    }

    const changeIpResult = validateChangeIpUrlForImport(changeIpUrlRaw);
    if (!changeIpResult.valid) {
        errors.push({ code: changeIpResult.code, params: {} });
    }

    const tags = normalizeTagsField(readField('tags'));
    const normalizedNameKey = name.toLowerCase();
    if (name && seenNames.has(normalizedNameKey)) {
        warnings.push({ code: 'duplicateName', params: {} });
    } else if (name) {
        seenNames.add(normalizedNameKey);
    }

    const data = {
        name,
        proxyStr,
        cookiesRaw,
        cookieCount: cookieInfo.count,
        cookieFormat: cookieInfo.format,
        startupUrls,
        tags,
        remark,
        changeIpUrl: changeIpResult.valid ? changeIpResult.value : ''
    };

    return {
        lineNumber: record.line,
        status: errors.length > 0 ? 'error' : 'valid',
        errors,
        warnings,
        data,
        preview: {
            name,
            proxySummary: summarizeProxyForPreview(proxyStr),
            cookieCount: cookieInfo.count,
            cookieFormat: cookieInfo.format,
            tags,
            hasChangeIpUrl: changeIpResult.valid && changeIpResult.value.length > 0,
            changeIpHost: changeIpResult.host || ''
        }
    };
}

export function parseBatchImportText(rawText) {
    const text = String(rawText === undefined || rawText === null ? '' : rawText).replace(/^\uFEFF/, '');
    if (!text.trim()) {
        return {
            delimiter: ',',
            headerDetected: false,
            headers: [],
            rows: [],
            totalRows: 0,
            validCount: 0,
            invalidCount: 0
        };
    }
    const delimiter = detectDelimiter(text);
    const parsedRows = parseDelimitedRows(text, delimiter);
    if (!parsedRows.length) {
        return {
            delimiter,
            headerDetected: false,
            headers: [],
            rows: [],
            totalRows: 0,
            validCount: 0,
            invalidCount: 0
        };
    }
    const firstRowColumns = parsedRows[0].cells.map(resolveHeaderColumn);
    const headerDetected = firstRowColumns.some(Boolean);
    let headerMap = null;
    let headers = [];
    let dataRecords = parsedRows;
    if (headerDetected) {
        headerMap = {};
        parsedRows[0].cells.forEach((cell, cellIndex) => {
            const column = resolveHeaderColumn(cell);
            if (column && headerMap[column] === undefined) headerMap[column] = cellIndex;
        });
        headers = BATCH_IMPORT_COLUMNS.filter((column) => headerMap[column] !== undefined);
        dataRecords = parsedRows.slice(1);
    }
    const seenNames = new Set();
    const rows = dataRecords.map((record) => buildImportRow(record, headerMap, seenNames));
    const validCount = rows.filter((row) => row.status === 'valid').length;
    return {
        delimiter,
        headerDetected,
        headers,
        rows,
        totalRows: rows.length,
        validCount,
        invalidCount: rows.length - validCount
    };
}

export function buildImportPayload(row) {
    const data = row && row.data ? row.data : {};
    return {
        name: data.name,
        proxyStr: data.proxyStr || '',
        tags: Array.isArray(data.tags) ? data.tags.slice() : [],
        notes: data.remark || '',
        startupUrls: Array.isArray(data.startupUrls) ? data.startupUrls.slice() : [],
        changeIpUrl: data.changeIpUrl || '',
        autoRefreshIpOnLaunch: false,
        preProxyOverride: 'default'
    };
}

export function escapeCsvCell(value) {
    const text = String(value === undefined || value === null ? '' : value);
    if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
    return text;
}

export function buildBatchImportTemplateCsv() {
    const exampleRows = [
        'Example-US',
        'http://user:password@proxy.example.com:8080',
        '[{"name":"sid","value":"demo","domain":".example.com"}]',
        'https://example.com|https://www.example.com',
        'clientA, US',
        'Example remark',
        'https://provider.example.com/change-ip?token=YOUR_TOKEN'
    ];
    return `${BATCH_IMPORT_COLUMNS.join(',')}\n${exampleRows.map(escapeCsvCell).join(',')}\n`;
}

export function formatImportIssue(issue, translateFn) {
    const code = String(issue && issue.code ? issue.code : '');
    const key = ISSUE_KEY_MAP[code] || '';
    let template = '';
    if (key && typeof translateFn === 'function') {
        const translated = translateFn(key);
        if (translated && translated !== key) template = translated;
    }
    if (!template) template = DEFAULT_ISSUE_MESSAGES[code] || '';
    if (!template) return code || 'Invalid row';
    let text = template;
    const params = issue && issue.params ? issue.params : {};
    Object.keys(params).forEach((name) => {
        text = text.split(`{${name}}`).join(String(params[name]));
    });
    return text;
}
