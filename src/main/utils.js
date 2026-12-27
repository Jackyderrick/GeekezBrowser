function decodeBase64Content(str) {
    try {
        if (!str) return '';
        const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
        const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
        return Buffer.from(padded, 'base64').toString('utf8');
    } catch (e) {
        return str;
    }
}

function safeDecodeUriComponent(value) {
    const raw = String(value || '');
    if (!raw) return '';
    try {
        return decodeURIComponent(raw);
    } catch (e) {
        return raw;
    }
}

function stripIpv6Brackets(host) {
    const trimmed = String(host || '').trim();
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        return trimmed.slice(1, -1);
    }
    return trimmed;
}

function parseProxyPort(rawPort, fallbackPort = null) {
    const source = rawPort === undefined || rawPort === null || rawPort === '' ? fallbackPort : rawPort;
    const port = Number.parseInt(String(source), 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error(`Invalid proxy port: ${rawPort}`);
    }
    return port;
}

const REMOVED_XRAY_TRANSPORTS = new Set(['h2', 'http', 'quic']);

function assertSupportedXrayTransport(network) {
    const normalized = String(network || 'tcp').trim().toLowerCase();
    if (REMOVED_XRAY_TRANSPORTS.has(normalized)) {
        throw new Error(`Unsupported Xray transport: ${normalized} (removed in Xray, use xhttp, ws, grpc, or tcp)`);
    }
    return normalized;
}

const PRIVATE_DOMAIN_SUFFIXES = [
    '.localhost',
    '.local',
    '.localdomain',
    '.lan',
    '.internal',
    '.home.arpa',
    '.test',
    '.invalid',
    '.example'
];

function isPrivateHost(host) {
    const cleanHost = stripIpv6Brackets(host).toLowerCase();
    if (!cleanHost) return false;
    if (cleanHost === 'localhost' || (!cleanHost.includes('.') && !cleanHost.includes(':'))) {
        return true;
    }
    if (PRIVATE_DOMAIN_SUFFIXES.some((suffix) => cleanHost.endsWith(suffix))) {
        return true;
    }
    const ipv4Match = cleanHost.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4Match) {
        const octets = ipv4Match.slice(1).map(Number);
        if (octets.some((octet) => octet < 0 || octet > 255)) return false;
        const [a, b] = octets;
        return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
    }
    if (cleanHost.includes(':')) {
        return cleanHost === '::1' || cleanHost.startsWith('fc') || cleanHost.startsWith('fd') || /^fe[89ab]/.test(cleanHost);
    }
    return false;
}

function buildFlatAuthSettings(address, port, username = '', password = '') {
    const settings = { address, port };
    if (username) {
        settings.user = username;
        settings.pass = password || '';
    }
    return settings;
}

function parseAlpnList(rawAlpn) {
    if (!rawAlpn) return undefined;
    const list = String(rawAlpn).split(',').map((item) => item.trim()).filter(Boolean);
    return list.length > 0 ? list : undefined;
}

function getProxyRemark(link) {
    if (!link) return '';
    link = link.trim();
    try {
        if (link.startsWith('vmess://')) {
            const base64Str = link.replace('vmess://', '');
            const configStr = decodeBase64Content(base64Str);
            const vmess = JSON.parse(configStr);
            return vmess.ps || '';
        } else if (link.includes('#')) {
            return decodeURIComponent(link.split('#')[1]).trim();
        }
    } catch (e) {
        return '';
    }
    return '';
}

function normalizeVmessSecurity(value) {
    const security = String(value || 'auto').toLowerCase();
    return security === 'none' || security === 'zero' ? 'auto' : security;
}

function firstQueryValue(params, ...keys) {
    for (const key of keys) {
        const value = params.get(key);
        if (value !== null && value !== '') return value;
    }
    return '';
}

function decodeUriUserInfo(value) {
    try {
        return decodeURIComponent(value || '');
    } catch {
        throw new Error('Invalid Hysteria 2 user info');
    }
}

function parseHysteria2Link(link, tag) {
    const urlObj = new URL(link);
    const params = urlObj.searchParams;
    const username = decodeUriUserInfo(urlObj.username);
    const password = decodeUriUserInfo(urlObj.password);
    const auth = password ? `${username}:${password}` : (username || firstQueryValue(params, 'auth'));
    const host = stripIpv6Brackets(urlObj.hostname);
    const port = parseProxyPort(urlObj.port, 443);
    if (!host) throw new Error('Invalid Hysteria 2 server address');

    const obfs = firstQueryValue(params, 'obfs').toLowerCase();
    const obfsPassword = firstQueryValue(params, 'obfs-password', 'obfsPassword');
    if (obfs && obfs !== 'none' && obfs !== 'salamander') throw new Error(`Unsupported Hysteria 2 obfuscation: ${obfs}`);
    if (obfs === 'salamander' && !obfsPassword) throw new Error('Hysteria 2 Salamander requires obfs-password');

    const tlsSettings = { serverName: firstQueryValue(params, 'sni') || host };
    const alpn = parseAlpnList(firstQueryValue(params, 'alpn'));
    if (alpn) tlsSettings.alpn = alpn;
    const pinSHA256 = firstQueryValue(params, 'pinSHA256', 'pin-sha256', 'pin');
    if (pinSHA256) tlsSettings.pinnedPeerCertSha256 = pinSHA256;
    const insecure = ['1', 'true', 'yes'].includes(firstQueryValue(params, 'insecure', 'allowInsecure').toLowerCase());
    if (insecure && !pinSHA256) {
        throw new Error('Hysteria 2 insecure TLS requires pinSHA256 with current Xray');
    }

    const hysteriaSettings = { version: 2 };
    if (auth) hysteriaSettings.auth = auth;
    const udpIdleTimeout = firstQueryValue(params, 'udpIdleTimeout', 'udp-idle-timeout');
    if (udpIdleTimeout) {
        hysteriaSettings.udpIdleTimeout = Number.parseInt(udpIdleTimeout, 10);
        if (!Number.isInteger(hysteriaSettings.udpIdleTimeout)) throw new Error('Invalid Hysteria 2 udpIdleTimeout');
    }

    const quicParams = {};
    const congestion = firstQueryValue(params, 'congestion');
    const up = firstQueryValue(params, 'up');
    const down = firstQueryValue(params, 'down');
    if (congestion) quicParams.congestion = congestion;
    if (up) quicParams.brutalUp = up;
    if (down) quicParams.brutalDown = down;

    const serverPorts = firstQueryValue(params, 'mport', 'serverPorts', 'server-ports');
    const hopInterval = firstQueryValue(params, 'hopInterval', 'hop-interval');
    if (serverPorts) {
        quicParams.udpHop = { ports: serverPorts };
        if (hopInterval) {
            quicParams.udpHop.interval = Number.parseInt(hopInterval, 10);
            if (!Number.isInteger(quicParams.udpHop.interval)) throw new Error('Invalid Hysteria 2 hop interval');
        }
    }

    const finalmask = {};
    if (obfs === 'salamander') finalmask.udp = [{ type: 'salamander', settings: { password: obfsPassword } }];
    if (Object.keys(quicParams).length) finalmask.quicParams = quicParams;

    const streamSettings = {
        network: 'hysteria',
        security: 'tls',
        tlsSettings,
        hysteriaSettings
    };
    if (Object.keys(finalmask).length) streamSettings.finalmask = finalmask;

    return {
        tag,
        protocol: 'hysteria',
        settings: { version: 2, address: host, port },
        streamSettings
    };
}

function parseProxyLink(link, tag) {
    let outbound = { tag };
    link = String(link || '').trim();

    try {
        if (link.startsWith('vmess://')) {
            const base64Str = link.replace('vmess://', '');
            const configStr = decodeBase64Content(base64Str);
            const vmess = JSON.parse(configStr);
            const host = stripIpv6Brackets(vmess.add);
            if (!host) throw new Error('Invalid VMess server address');
            const port = parseProxyPort(vmess.port);
            const rawNet = assertSupportedXrayTransport(vmess.net || 'tcp');
            const net = rawNet === 'splithttp' ? 'xhttp' : rawNet;

            outbound.protocol = 'vmess';
            outbound.settings = {
                address: host,
                port,
                id: vmess.id,
                security: normalizeVmessSecurity(vmess.scy)
            };

            outbound.streamSettings = {
                network: net,
                security: vmess.tls || 'none'
            };

            if (net === 'ws') {
                outbound.streamSettings.wsSettings = { path: vmess.path || '/', host: vmess.host || '' };
            } else if (net === 'grpc') {
                outbound.streamSettings.grpcSettings = { serviceName: vmess.path || vmess.serviceName || '' };
            } else if (net === 'xhttp') {
                outbound.streamSettings.xhttpSettings = {
                    path: vmess.path || '/',
                    host: vmess.host || '',
                    mode: vmess.type && vmess.type !== 'none' ? vmess.type : 'auto'
                };
            } else if (net === 'kcp') {
                outbound.streamSettings.kcpSettings = { header: { type: vmess.type || 'none' }, seed: vmess.path || '' };
            }

            if (vmess.tls === 'tls') {
                outbound.streamSettings.tlsSettings = {
                    serverName: vmess.sni || vmess.host || host,
                    fingerprint: 'chrome',
                    alpn: parseAlpnList(vmess.alpn)
                };
            }
        }
        else if (/^(?:hy2|hysteria2):\/\//i.test(link)) {
            outbound = parseHysteria2Link(link, tag);
        }
        else if (link.startsWith('vless://')) {
            const urlObj = new URL(link);
            const params = urlObj.searchParams;
            const host = stripIpv6Brackets(urlObj.hostname);
            if (!host) throw new Error('Invalid VLESS server address');
            const port = parseProxyPort(urlObj.port, 443);
            const security = String(params.get('security') || 'none').toLowerCase();
            const encryption = params.get('encryption') || 'none';
            const rawType = assertSupportedXrayTransport(params.get('type') || 'tcp');
            if (security === 'none' && encryption.toLowerCase() === 'none' && !isPrivateHost(host)) {
                throw new Error('VLESS without TLS, Reality, or encryption is prohibited for public addresses');
            }
            const type = rawType === 'splithttp' ? 'xhttp' : rawType;

            outbound.protocol = 'vless';
            outbound.settings = {
                address: host,
                port,
                id: safeDecodeUriComponent(urlObj.username),
                encryption,
                flow: params.get('flow') || ''
            };

            outbound.streamSettings = { network: type, security };

            if (type === 'ws') {
                outbound.streamSettings.wsSettings = { path: params.get('path') || '/', host: params.get('host') || '' };
            } else if (type === 'grpc') {
                outbound.streamSettings.grpcSettings = { serviceName: params.get('serviceName') || '' };
            } else if (type === 'xhttp') {
                outbound.streamSettings.xhttpSettings = {
                    path: params.get('path') || '/',
                    host: params.get('host') || '',
                    mode: params.get('mode') || 'stream-up'
                };
            } else if (type === 'kcp') {
                outbound.streamSettings.kcpSettings = { header: { type: params.get('headerType') || 'none' }, seed: params.get('seed') || '' };
            }

            if (security === 'tls') {
                outbound.streamSettings.tlsSettings = {
                    serverName: params.get('sni') || params.get('host') || host,
                    fingerprint: params.get('fp') || 'chrome',
                    alpn: parseAlpnList(params.get('alpn'))
                };
            } else if (security === 'reality') {
                outbound.streamSettings.realitySettings = {
                    show: false,
                    fingerprint: params.get('fp') || 'chrome',
                    serverName: params.get('sni') || params.get('host') || '',
                    publicKey: params.get('pbk') || '',
                    shortId: params.get('sid') || '',
                    spiderX: params.get('spx') || ''
                };
            }
        }
        else if (link.startsWith('trojan://')) {
            const urlObj = new URL(link);
            const params = urlObj.searchParams;
            const host = stripIpv6Brackets(urlObj.hostname);
            if (!host) throw new Error('Invalid Trojan server address');
            const port = parseProxyPort(urlObj.port, 443);
            const rawType = assertSupportedXrayTransport(params.get('type') || 'tcp');
            const type = rawType === 'splithttp' ? 'xhttp' : rawType;
            const security = String(params.get('security') || 'tls').toLowerCase();

            outbound.protocol = 'trojan';
            outbound.settings = {
                address: host,
                port,
                password: safeDecodeUriComponent(urlObj.username)
            };
            outbound.streamSettings = {
                network: type,
                security
            };
            if (type === 'ws') {
                outbound.streamSettings.wsSettings = { path: params.get('path') || '/', host: params.get('host') || '' };
            } else if (type === 'grpc') {
                outbound.streamSettings.grpcSettings = { serviceName: params.get('serviceName') || '' };
            } else if (type === 'xhttp') {
                outbound.streamSettings.xhttpSettings = {
                    path: params.get('path') || '/',
                    host: params.get('host') || '',
                    mode: params.get('mode') || 'stream-up'
                };
            }
            if (security === 'tls') {
                outbound.streamSettings.tlsSettings = {
                    serverName: params.get('sni') || host,
                    fingerprint: params.get('fp') || 'chrome',
                    alpn: parseAlpnList(params.get('alpn'))
                };
            } else if (security === 'reality') {
                outbound.streamSettings.realitySettings = {
                    show: false,
                    fingerprint: params.get('fp') || 'chrome',
                    serverName: params.get('sni') || params.get('host') || '',
                    publicKey: params.get('pbk') || '',
                    shortId: params.get('sid') || '',
                    spiderX: params.get('spx') || ''
                };
            }
        }
        else if (link.startsWith('ss://')) {
            let raw = link.replace('ss://', '');
            if (raw.includes('#')) raw = raw.split('#')[0];
            let method;
            let password;
            let host;
            let port;

            if (raw.includes('@')) {
                const atIndex = raw.lastIndexOf('@');
                const userPart = raw.substring(0, atIndex);
                const hostPart = raw.substring(atIndex + 1);

                if (!userPart.includes(':')) {
                    const decoded = decodeBase64Content(userPart);
                    if (decoded.includes(':')) {
                        const colonIdx = decoded.indexOf(':');
                        method = decoded.substring(0, colonIdx);
                        password = decoded.substring(colonIdx + 1);
                    } else {
                        throw new Error('Invalid SS User Part');
                    }
                } else {
                    const colonIdx = userPart.indexOf(':');
                    method = safeDecodeUriComponent(userPart.substring(0, colonIdx));
                    password = safeDecodeUriComponent(userPart.substring(colonIdx + 1));
                }

                const lastColonIndex = hostPart.lastIndexOf(':');
                if (lastColonIndex === -1) {
                    host = hostPart;
                    port = '8388';
                } else {
                    host = hostPart.substring(0, lastColonIndex);
                    port = hostPart.substring(lastColonIndex + 1);
                }

                if (port.includes('?')) port = port.split('?')[0];
                if (port.includes('/')) port = port.split('/')[0];
                host = stripIpv6Brackets(host);
            } else {
                const decoded = decodeBase64Content(raw);
                const match = decoded.match(/^(.*?):(.*?)@(.*?):(\d+)$/);
                if (match) {
                    [, method, password, host, port] = match;
                } else {
                    const parts = decoded.split(':');
                    if (parts.length >= 4) {
                        method = parts[0];
                        password = parts[1];
                        host = parts[2];
                        port = parts[3];
                    }
                }
                host = stripIpv6Brackets(host);
            }

            outbound.protocol = 'shadowsocks';

            if (!host || !method) {
                throw new Error('Invalid Shadowsocks server configuration');
            }
            if (['none', 'plain'].includes(String(method).toLowerCase())) {
                throw new Error(`Unsupported Shadowsocks cipher method: ${method}`);
            }

            outbound.settings = {
                address: host,
                port: parseProxyPort(port),
                method,
                password: password || '',
                level: 1
            };

            outbound.streamSettings = {
                network: 'tcp'
            };

            const fullLinkForParams = link.split('#')[0];
            if (fullLinkForParams.includes('?')) {
                const queryStr = fullLinkForParams.split('?')[1];
                const urlParams = new URLSearchParams(queryStr);

                if (urlParams.get('uot') === '1' || urlParams.get('uot') === 'true') {
                    outbound.settings.uot = true;
                }

                const plugin = urlParams.get('plugin');
                if (plugin && plugin.includes('obfs')) {
                    const pluginParts = plugin.split(';');
                    let obfsType = '';
                    let obfsHost = '';
                    pluginParts.forEach((part) => {
                        const kv = part.split('=');
                        if (kv[0] === 'obfs') obfsType = kv[1];
                        if (kv[0] === 'obfs-host') obfsHost = kv[1];
                    });
                    if (obfsType === 'http') {
                        outbound.streamSettings = {
                            network: 'tcp',
                            tcpSettings: {
                                header: {
                                    type: 'http',
                                    request: {
                                        version: '1.1',
                                        method: 'GET',
                                        path: ['/'],
                                        headers: {
                                            Host: obfsHost ? [obfsHost] : [],
                                            'User-Agent': [],
                                            'Accept-Encoding': ['gzip, deflate'],
                                            Connection: ['keep-alive'],
                                            Pragma: 'no-cache'
                                        }
                                    }
                                }
                            }
                        };
                    } else if (obfsType === 'tls') {
                        outbound.streamSettings = {
                            network: 'tcp',
                            security: 'tls',
                            tlsSettings: {
                                serverName: obfsHost || host
                            }
                        };
                    }
                }
            }

            outbound.mux = {
                enabled: false,
                concurrency: -1
            };
        } else if (link.startsWith('socks')) {
            outbound.protocol = 'socks';

            let cleanLink = link.replace(/^socks5?:\/\//, '');
            const hashIndex = cleanLink.indexOf('#');
            if (hashIndex !== -1) {
                cleanLink = cleanLink.substring(0, hashIndex);
            }

            const atIndex = cleanLink.lastIndexOf('@');
            let username = '';
            let password = '';
            let serverPart = cleanLink;

            if (atIndex !== -1) {
                const authPart = cleanLink.substring(0, atIndex);
                serverPart = cleanLink.substring(atIndex + 1);

                const plainColonIndex = authPart.indexOf(':');
                if (plainColonIndex !== -1) {
                    username = safeDecodeUriComponent(authPart.substring(0, plainColonIndex));
                    password = safeDecodeUriComponent(authPart.substring(plainColonIndex + 1));
                } else {
                    const looksBase64 = /^[A-Za-z0-9+/=_-]+$/.test(authPart);
                    if (looksBase64) {
                        const decoded = decodeBase64Content(authPart);
                        const decodedColonIndex = decoded.indexOf(':');
                        if (decodedColonIndex !== -1) {
                            username = decoded.substring(0, decodedColonIndex);
                            password = decoded.substring(decodedColonIndex + 1);
                        } else {
                            username = authPart;
                        }
                    } else {
                        username = authPart;
                    }
                }
            }

            let address = serverPart;
            let port = 1080;
            try {
                const serverUrl = new URL(`socks://${serverPart}`);
                address = stripIpv6Brackets(serverUrl.hostname);
                port = parseProxyPort(serverUrl.port, 1080);
            } catch (e) {
                const colonIndex = serverPart.lastIndexOf(':');
                address = stripIpv6Brackets(colonIndex !== -1 ? serverPart.substring(0, colonIndex) : serverPart);
                port = parseProxyPort(colonIndex !== -1 ? serverPart.substring(colonIndex + 1) : 1080, 1080);
            }

            if (!address) throw new Error('Invalid SOCKS server address');
            outbound.settings = buildFlatAuthSettings(address, port, username, password);
        } else if (link.includes(':') && !link.includes('://')) {
            const parts = link.split(':');
            if (parts.length === 4) {
                outbound.protocol = 'socks';
                outbound.settings = buildFlatAuthSettings(parts[0], parseProxyPort(parts[1]), parts[2], parts[3]);
            } else if (parts.length === 2) {
                outbound.protocol = 'socks';
                outbound.settings = buildFlatAuthSettings(parts[0], parseProxyPort(parts[1]));
            } else {
                throw new Error('Invalid IP:Port:User:Pass format');
            }
        } else if (link.startsWith('http://') || link.startsWith('https://')) {
            const urlObj = new URL(link);
            const host = stripIpv6Brackets(urlObj.hostname);
            if (!host) throw new Error('Invalid HTTP server address');
            const defaultPort = urlObj.protocol === 'https:' ? 443 : 80;
            const port = parseProxyPort(urlObj.port, defaultPort);
            outbound.protocol = 'http';
            outbound.settings = buildFlatAuthSettings(
                host,
                port,
                safeDecodeUriComponent(urlObj.username),
                safeDecodeUriComponent(urlObj.password)
            );
            if (urlObj.protocol === 'https:') {
                outbound.streamSettings = {
                    security: 'tls',
                    tlsSettings: { serverName: host }
                };
            }
        } else {
            throw new Error('Unsupported protocol');
        }
    } catch (e) {
        console.error('Parse Proxy Error:', e?.message || e);
        throw e;
    }
    return outbound;
}

function sanitizeXrayDiagnosticText(rawText) {
    let text = String(rawText || '').trim();
    if (!text) return '';
    text = text.replace(/failed to load config files:\s*\[[^\]]*\]/gi, 'failed to load config');
    text = text.replace(/(?:[A-Za-z]:\\|\/)[^\s"'<>\]\)]*(?:test_config_[^\s"'<>\]\)]*|config\.json)/gi, '[config.json]');
    text = text.replace(/\b(?:vless|vmess|trojan|shadowsocks|ss|socks5?|https?|hy2|hysteria2):\/\/[^\s"'<>\]\)]+/gi, '[REDACTED_URL]');
    text = text.replace(/\b[^\s:@/"']+:[^\s@/"']+@(?=[A-Za-z0-9.\-\[:])/g, '[REDACTED_AUTH]@');
    text = text.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[REDACTED_UUID]');
    text = text.replace(/(["']?\b(?:password|passwd|pass|secret|token|auth|username|user|publickey|privatekey|key|pbk|shortid|sid|uuid)\b["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}\]]+)/gi, '$1[REDACTED]');
    text = text.replace(/(["']?\b(?:password|passwd|pass|secret|token|auth|username|user|publickey|privatekey|key|pbk|shortid|sid|uuid)\b["']?\s+)(?:"[^"]*"|'[^']*')/gi, '$1[REDACTED]');
    return text.replace(/\s+/g, ' ').trim();
}

function extractXrayStartupFailureSummary(logText, maxLength = 220) {
    const raw = String(logText || '');
    if (!raw) return '';
    const marker = 'Failed to start:';
    const lastIdx = raw.lastIndexOf(marker);
    if (lastIdx === -1) return '';
    const tailSlice = raw.slice(lastIdx + marker.length);
    const firstLine = tailSlice.split(/\r?\n/)[0].trim();
    if (!firstLine) return '';
    const sanitizedLine = sanitizeXrayDiagnosticText(firstLine);
    const segments = sanitizedLine
        .split(/\s*>\s*/)
        .map((segment) => segment.replace(/^(?:main|infra\/conf|common\/errors|app\/proxyman\/inbound|transport\/internet):\s*/i, '').trim())
        .filter((segment) => segment && !/^failed to load config$/i.test(segment) && !/^failed to build outbound config with tag\s+\S+$/i.test(segment));
    const chosen = segments.length > 2 ? segments.slice(-2).join(' > ') : (segments.join(' > ') || sanitizedLine);
    return chosen.length > maxLength ? `${chosen.slice(0, maxLength - 3)}...` : chosen;
}

function buildProxyStartupErrorDetail(reason, logTail, maxLength = 240) {
    const cleanReason = sanitizeXrayDiagnosticText(reason);
    const xraySummary = extractXrayStartupFailureSummary(logTail, maxLength);
    let combined = xraySummary || cleanReason;
    if (xraySummary && cleanReason && !xraySummary.toLowerCase().includes(cleanReason.toLowerCase())) {
        const hasExitOrPortContext = /\b(?:code:\s*\d+|port\s+\d+|timeout)\b/i.test(cleanReason);
        if (hasExitOrPortContext) {
            combined = `${cleanReason}; ${xraySummary}`;
        }
    }
    if (!combined) return '';
    return combined.length > maxLength ? `${combined.slice(0, maxLength - 3)}...` : combined;
}

function deriveUtlsFingerprint(profileFingerprint = {}) {
    if (profileFingerprint.uaMode === 'none') return '';

    const browserType = String(profileFingerprint.browserType || '').toLowerCase();
    const major = Number(profileFingerprint.browserMajorVersion) || 0;

    if (browserType === 'edge') {
        if (major >= 132) return 'edge';
        if (major >= 126) return 'chrome';
        return 'randomized';
    }

    if (major >= 134) return 'chrome';
    if (major >= 128) return 'randomized';
    if (major >= 123) return 'hellorandomizednoalpn';
    return 'chrome';
}

function applyUtlsFingerprint(outbound, utlsFingerprint) {
    if (!outbound || !utlsFingerprint || !outbound.streamSettings) return;

    const stream = outbound.streamSettings;
    if (stream.security === 'tls') {
        if (!stream.tlsSettings) stream.tlsSettings = {};
        stream.tlsSettings.fingerprint = utlsFingerprint;
    }

    if (stream.security === 'reality') {
        if (!stream.realitySettings) stream.realitySettings = {};
        stream.realitySettings.fingerprint = utlsFingerprint;
    }
}

function generateXrayConfig(mainProxyStr, localPort, preProxyConfig = null, profileFingerprint = null) {
    const outbounds = [];
    const utlsFingerprint = deriveUtlsFingerprint(profileFingerprint || {});
    const mainOutbound = parseProxyLink(mainProxyStr, 'proxy_main');
    applyUtlsFingerprint(mainOutbound, utlsFingerprint);

    if (preProxyConfig && preProxyConfig.preProxies && preProxyConfig.preProxies.length > 0) {
        const target = preProxyConfig.preProxies[0];
        const preOutbound = parseProxyLink(target.url, 'proxy_pre');
        applyUtlsFingerprint(preOutbound, utlsFingerprint);
        outbounds.push(preOutbound);
        mainOutbound.streamSettings = mainOutbound.streamSettings || {};
        mainOutbound.streamSettings.sockopt = {
            ...(mainOutbound.streamSettings.sockopt || {}),
            dialerProxy: 'proxy_pre'
        };
    }

    outbounds.push(mainOutbound);
    outbounds.push({ protocol: 'freedom', tag: 'direct' });
    outbounds.push({ protocol: 'blackhole', tag: 'block_local_loopback' });

    return {
        log: { loglevel: 'warning' },
        inbounds: [{
            port: localPort,
            listen: '127.0.0.1',
            protocol: 'socks',
            settings: { udp: true },
            sniffing: {
                enabled: true,
                destOverride: ['http', 'tls', 'quic'],
                routeOnly: false
            }
        }],
        outbounds,
        routing: {
            domainStrategy: 'AsIs',
            rules: [
                { type: 'field', outboundTag: 'block_local_loopback', ip: ['127.0.0.0/8', '0.0.0.0/8', '169.254.0.0/16', '::1/128', 'fe80::/10', 'fc00::/7'] },
                { type: 'field', outboundTag: 'block_local_loopback', domain: ['domain:localhost'] },
                { type: 'field', outboundTag: 'proxy_main', port: '0-65535' }
            ]
        }
    };
}

export {
    generateXrayConfig,
    parseProxyLink,
    getProxyRemark,
    sanitizeXrayDiagnosticText,
    extractXrayStartupFailureSummary,
    buildProxyStartupErrorDetail
};
