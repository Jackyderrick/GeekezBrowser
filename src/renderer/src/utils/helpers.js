/**
 * 通用工具函数模块 - 提取自 old_renderer.js
 */

/**
 * 解码 Base64 内容，兼容 URL 安全格式并处理 UTF-8
 */
export function decodeBase64Content(str) {
    try {
        str = str.replace(/-/g, '+').replace(/_/g, '/');
        return decodeURIComponent(atob(str).split('').map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join(''));
    } catch (e) { 
        try {
            return atob(str); 
        } catch (err) {
            return str;
        }
    }
}

/**
 * 从代理链接中提取备注 (ps 字段或 # 后缀)
 */
export function getProxyRemark(link) {
    if (!link) return '';
    link = link.trim();
    try {
        if (link.startsWith('vmess://')) {
            const base64Str = link.replace('vmess://', '');
            const configStr = decodeBase64Content(base64Str);
            try { return JSON.parse(configStr).ps || ''; } catch (e) { return ''; }
        } else if (link.includes('#')) {
            return decodeURIComponent(link.split('#')[1]).trim();
        }
    } catch (e) { }
    return '';
}

function isUnsupportedXrayInsecureValue(value) {
    const normalized = String(value || '').trim().toLowerCase();
    return normalized === '1' || normalized === 'true';
}

function readProxySearchParams(link) {
    const value = String(link || '').trim();
    if (!value || !value.includes('?')) return null;

    try {
        return new URL(value).searchParams;
    } catch (e) {
        const queryStart = value.indexOf('?');
        if (queryStart === -1) return null;
        const hashStart = value.indexOf('#', queryStart);
        const query = hashStart === -1
            ? value.slice(queryStart + 1)
            : value.slice(queryStart + 1, hashStart);
        return new URLSearchParams(query);
    }
}

function hasHysteria2CertificatePin(link, params) {
    const scheme = String(link || '').trim().split(':', 1)[0].toLowerCase();
    if (scheme !== 'hy2' && scheme !== 'hysteria2') return false;
    return Boolean(params.get('pinSHA256') || params.get('pin-sha256') || params.get('pin'));
}

export function hasUnsupportedXrayInsecureParam(link) {
    const params = readProxySearchParams(link);
    if (!params) return false;
    if (hasHysteria2CertificatePin(link, params)) return false;

    for (const [key, value] of params.entries()) {
        const normalizedKey = String(key || '').trim().toLowerCase();
        if (
            (normalizedKey === 'insecure' || normalizedKey === 'allowinsecure') &&
            isUnsupportedXrayInsecureValue(value)
        ) {
            return true;
        }
    }
    return false;
}

export function countUnsupportedXrayInsecureLinks(input) {
    const lines = Array.isArray(input)
        ? input.map(item => String(item || '').trim()).filter(Boolean)
        : String(input || '').split(/[\r\n]+/).map(item => item.trim()).filter(Boolean);
    return lines.filter(hasUnsupportedXrayInsecureParam).length;
}

export function formatUnsupportedXrayInsecureWarning(count) {
    if (count <= 0) return '';

    const template = window.t
        ? window.t('unsupportedXrayInsecureWarn')
        : 'Xray-core no longer supports insecure/allowInsecure=1. The original link was kept, but this parameter will be ignored at runtime. Affected nodes: {count}.';
    return String(template).replace('{count}', String(count));
}

export function getUnsupportedXrayInsecureWarning(input) {
    return formatUnsupportedXrayInsecureWarning(countUnsupportedXrayInsecureLinks(input));
}

/**
 * 生成 UUID v4
 */
export function uuidv4() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0;
        const v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}
