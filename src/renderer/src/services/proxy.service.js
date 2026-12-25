import { ipcService } from './ipc.service';
import {
    countUnsupportedXrayInsecureLinks,
    decodeBase64Content,
    getProxyRemark,
    uuidv4
} from '../utils/helpers';

const SUPPORTED_PROXY_PROTOCOLS = new Set([
    'http',
    'https',
    'socks',
    'socks4',
    'socks4a',
    'socks5',
    'socks5h',
    'vmess',
    'vless',
    'trojan',
    'ss',
    'ssr',
    'hysteria',
    'hysteria2',
    'hy2',
    'tuic',
    'wireguard',
    'wg',
    'snell'
]);

const PROXY_SCHEME_PATTERN = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//;
const BARE_HOST_PORT_PATTERN = /^(?:\[[^\]]+\]|[^\s:@/]+):(\d{1,5})$/;

const INVALID_REASON_KEYS = {
    missingScheme: 'proxyUxReasonMissingScheme',
    unsupportedProtocol: 'proxyUxReasonUnsupportedProtocol',
    missingAddress: 'proxyUxReasonMissingAddress',
    invalidFormat: 'proxyUxReasonInvalidFormat',
    invalidPort: 'proxyUxReasonInvalidPort'
};

const INVALID_REASON_FALLBACKS = {
    missingScheme: 'Missing protocol prefix',
    unsupportedProtocol: 'Unsupported proxy protocol',
    missingAddress: 'Missing proxy server address',
    invalidFormat: 'Invalid proxy link format',
    invalidPort: 'Invalid port number'
};

const resolveProxyLineInvalidReason = (line) => {
    const schemeMatch = line.match(PROXY_SCHEME_PATTERN);
    if (!schemeMatch) {
        if (!line.includes(':')) return 'missingScheme';
        const hostPortMatch = line.match(BARE_HOST_PORT_PATTERN);
        if (!hostPortMatch) return 'missingScheme';
        const port = Number(hostPortMatch[1]);
        return port >= 1 && port <= 65535 ? '' : 'invalidPort';
    }
    const scheme = schemeMatch[1].toLowerCase();
    if (!SUPPORTED_PROXY_PROTOCOLS.has(scheme)) return 'unsupportedProtocol';
    const remainder = line.slice(schemeMatch[0].length).trim();
    if (!remainder) return 'missingAddress';
    if (scheme === 'ss' || scheme === 'ssr') return '';
    if (scheme === 'vmess') {
        const decoded = decodeBase64Content(remainder);
        let vmessConfig = null;
        try {
            vmessConfig = JSON.parse(decoded);
        } catch (parseError) {
            return 'invalidFormat';
        }
        if (!vmessConfig || !String(vmessConfig.add || '').trim()) return 'missingAddress';
        return '';
    }
    try {
        const parsedUrl = new URL(line);
        if (!parsedUrl.hostname) return 'missingAddress';
    } catch (urlError) {
        return 'invalidFormat';
    }
    return '';
};

export function analyzeProxyLines(rawText) {
    const sourceText = String(rawText ?? '');
    const validLines = [];
    const invalidLines = [];
    if (!sourceText.trim()) return { total: 0, validLines, invalidLines };
    sourceText.split(/\r?\n/).forEach((rawLine, index) => {
        const text = String(rawLine || '').trim();
        if (!text) return;
        const reason = resolveProxyLineInvalidReason(text);
        if (!reason) {
            validLines.push({ lineNumber: index + 1, text });
            return;
        }
        invalidLines.push({ lineNumber: index + 1, text, reason });
    });
    return { total: validLines.length + invalidLines.length, validLines, invalidLines };
}

export function getProxyInvalidReasonText(reason) {
    const key = INVALID_REASON_KEYS[reason];
    const fallback = INVALID_REASON_FALLBACKS[reason] || reason || '';
    if (!key) return fallback;
    if (typeof window === 'undefined' || !window.t) return fallback;
    const translated = window.t(key);
    return translated && translated !== key ? translated : fallback;
}

export const proxyService = {
    analyzeProxyLines(rawText) {
        return analyzeProxyLines(rawText);
    },

    async testLatency(url) {
        try {
            const res = await ipcService.invoke('test-proxy-latency', url);
            return {
                success: res.success,
                latency: res.success ? res.latency : -1,
                error: res.success ? '' : (res.msg || 'Fail')
            };
        } catch (error) {
            return { success: false, latency: -1, error: error.message || 'Error' };
        }
    },

    async testBatchLatency(nodes) {
        try {
            return await ipcService.invoke(
                'test-proxy-latency-batch',
                nodes.map((p) => ({ id: p.id, url: p.url }))
            );
        } catch (error) {
            const promises = nodes.map(async (p) => {
                const res = await this.testLatency(p.url);
                return { id: p.id, ...res };
            });
            return await Promise.all(promises);
        }
    },

    async syncSubscription(sub) {
        try {
            const content = await ipcService.invoke('fetch-url', sub.url);
            let decoded = content;
            try {
                if (!content.includes('://')) {
                    decoded = decodeBase64Content(content);
                }
            } catch (decodeError) {
                console.warn('[Proxy Service] Base64 decode failed, using raw content');
            }
            const analysis = analyzeProxyLines(decoded);
            const newNodes = [];
            let count = 0;
            let unsupportedInsecureCount = 0;
            analysis.validLines.forEach((entry) => {
                const line = entry.text;
                unsupportedInsecureCount += countUnsupportedXrayInsecureLinks([line]);
                const remark = getProxyRemark(line) || `Node ${count + 1}`;
                newNodes.push({
                    id: uuidv4(),
                    remark,
                    url: line,
                    enable: true,
                    groupId: sub.id
                });
                count++;
            });
            return {
                success: true,
                count,
                nodes: newNodes,
                unsupportedInsecureCount,
                invalidLines: analysis.invalidLines,
                invalidCount: analysis.invalidLines.length
            };
        } catch (error) {
            console.error('[Proxy Service] Sync failed:', error);
            return { success: false, error: error.message || 'Update failed' };
        }
    },

    async saveSettings(settings) {
        return await ipcService.saveSettings(settings);
    }
};
