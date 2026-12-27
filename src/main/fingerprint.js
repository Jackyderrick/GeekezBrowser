const os = require('os');
const fs = require('fs');
const path = require('path');
const { applyStableAudioNoise } = require('./audio-noise');
const { applyStableCanvasNoise, isStableCanvasNoiseSeed } = require('./canvas-noise');
const { selectStableMediaDevices } = require('./media-device-profile');
const { selectStableVoices } = require('./voice-profile');
const { getKernelVersion } = require('./kernel-version');
const { applyStableWebglReadPixelsNoise } = require('./webgl-noise');

const RESOLUTIONS = [
    { w: 1920, h: 1080 },
    { w: 2560, h: 1440 },
    { w: 1366, h: 768 },
    { w: 1536, h: 864 },
    { w: 1440, h: 900 }
];

// 本机只内置一个 Chromium 内核，UA 版本必须与内核主版本严格一致：
// 声明较低的主版本却运行更高内核，会暴露 JS 特性集与 UA 不符，属于可检测特征。
const KERNEL_VERSION = getKernelVersion();
const KERNEL_MAJOR_VERSION = KERNEL_VERSION ? KERNEL_VERSION.major : null;
const BROWSER_MAJOR_VERSIONS = KERNEL_MAJOR_VERSION
    ? [KERNEL_MAJOR_VERSION]
    : Array.from({ length: 19 }, (_, i) => 129 + i); // 129 - 147（无法探测内核时的兜底）
const BROWSER_TYPES = ['chrome'];
const UTLS_SIGNATURES = [
    'none',
    'chrome',
    'edge',
    'firefox',
    'safari',
    'ios',
    'android',
    'qq',
    '360',
    'random',
    'randomized',
    'hellorandomizednoalpn'
];
const BROWSER_FULL_VERSION_POOL = [
    '147.0.0.0',
    '146.0.0.0',
    '145.0.0.0',
    '144.0.0.0',
    '143.0.0.0',
    '142.0.0.0',
    '141.0.0.0',
    '140.0.0.0',
    '139.0.0.0',
    '138.0.0.0',
    '137.0.0.0',
    '136.0.0.0',
    '135.0.0.0',
    '134.0.0.0',
    '133.0.0.0',
    '132.0.0.0',
    '131.0.0.0',
    '130.0.0.0',
    '129.0.0.0'
];
const BROWSER_FULL_VERSION_BY_MAJOR = BROWSER_FULL_VERSION_POOL.reduce((acc, version) => {
    const major = String(version).split('.')[0];
    if (!acc[major]) acc[major] = [];
    if (!acc[major].includes(version)) acc[major].push(version);
    return acc;
}, {});

const WEBGL_CATALOG = {
    windows: [
        {
            id: 'win_intel_uhd_620',
            vendor: 'Google Inc. (Intel)',
            renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00003EA0) Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'Intel Inc.',
            unmaskedRenderer: 'Intel(R) UHD Graphics 620',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_intel_uhd_630',
            vendor: 'Google Inc. (Intel)',
            renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'Intel Inc.',
            unmaskedRenderer: 'Intel(R) UHD Graphics 630',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_intel_iris_xe',
            vendor: 'Google Inc. (Intel)',
            renderer: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'Intel Inc.',
            unmaskedRenderer: 'Intel(R) Iris(R) Xe Graphics',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_nvidia_gtx_1050',
            vendor: 'Google Inc. (NVIDIA)',
            renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1050 Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'NVIDIA Corporation',
            unmaskedRenderer: 'NVIDIA GeForce GTX 1050/PCIe/SSE2',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_nvidia_gtx_1060',
            vendor: 'Google Inc. (NVIDIA)',
            renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1060 6GB Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'NVIDIA Corporation',
            unmaskedRenderer: 'NVIDIA GeForce GTX 1060 6GB/PCIe/SSE2',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_nvidia_gtx_1660',
            vendor: 'Google Inc. (NVIDIA)',
            renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'NVIDIA Corporation',
            unmaskedRenderer: 'NVIDIA GeForce GTX 1660 SUPER/PCIe/SSE2',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_nvidia_rtx_2060',
            vendor: 'Google Inc. (NVIDIA)',
            renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 2060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'NVIDIA Corporation',
            unmaskedRenderer: 'NVIDIA GeForce RTX 2060/PCIe/SSE2',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_nvidia_rtx_3060',
            vendor: 'Google Inc. (NVIDIA)',
            renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'NVIDIA Corporation',
            unmaskedRenderer: 'NVIDIA GeForce RTX 3060/PCIe/SSE2',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_nvidia_rtx_3070',
            vendor: 'Google Inc. (NVIDIA)',
            renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'NVIDIA Corporation',
            unmaskedRenderer: 'NVIDIA GeForce RTX 3070/PCIe/SSE2',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_nvidia_rtx_3080',
            vendor: 'Google Inc. (NVIDIA)',
            renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'NVIDIA Corporation',
            unmaskedRenderer: 'NVIDIA GeForce RTX 3080/PCIe/SSE2',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_nvidia_rtx_4060',
            vendor: 'Google Inc. (NVIDIA)',
            renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'NVIDIA Corporation',
            unmaskedRenderer: 'NVIDIA GeForce RTX 4060/PCIe/SSE2',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_nvidia_rtx_4070',
            vendor: 'Google Inc. (NVIDIA)',
            renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'NVIDIA Corporation',
            unmaskedRenderer: 'NVIDIA GeForce RTX 4070/PCIe/SSE2',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_nvidia_rtx_4080',
            vendor: 'Google Inc. (NVIDIA)',
            renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4080 Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'NVIDIA Corporation',
            unmaskedRenderer: 'NVIDIA GeForce RTX 4080/PCIe/SSE2',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_amd_rx_580',
            vendor: 'Google Inc. (AMD)',
            renderer: 'ANGLE (AMD, Radeon RX 580 Series Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'ATI Technologies Inc.',
            unmaskedRenderer: 'Radeon RX 580 Series',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_amd_rx_6600',
            vendor: 'Google Inc. (AMD)',
            renderer: 'ANGLE (AMD, AMD Radeon RX 6600 XT Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'ATI Technologies Inc.',
            unmaskedRenderer: 'AMD Radeon RX 6600 XT',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_amd_rx_6700',
            vendor: 'Google Inc. (AMD)',
            renderer: 'ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'ATI Technologies Inc.',
            unmaskedRenderer: 'AMD Radeon RX 6700 XT',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_amd_rx_6800',
            vendor: 'Google Inc. (AMD)',
            renderer: 'ANGLE (AMD, AMD Radeon RX 6800 XT Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'ATI Technologies Inc.',
            unmaskedRenderer: 'AMD Radeon RX 6800 XT',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_amd_vega_8',
            vendor: 'Google Inc. (AMD)',
            renderer: 'ANGLE (AMD, AMD Radeon(TM) Vega 8 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'ATI Technologies Inc.',
            unmaskedRenderer: 'AMD Radeon(TM) Vega 8 Graphics',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_nvidia_1650',
            vendor: 'Google Inc. (NVIDIA)',
            renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 (0x00001F99) Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'NVIDIA Corporation',
            unmaskedRenderer: 'NVIDIA GeForce GTX 1650/PCIe/SSE2',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'win_amd_rx6600',
            vendor: 'Google Inc. (AMD)',
            renderer: 'ANGLE (AMD, AMD Radeon RX 6600 XT Direct3D11 vs_5_0 ps_5_0, D3D11)',
            unmaskedVendor: 'ATI Technologies Inc.',
            unmaskedRenderer: 'AMD Radeon RX 6600 XT',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        }
    ],
    mac: [
        {
            id: 'mac_apple_m1',
            vendor: 'Google Inc. (Apple)',
            renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)',
            unmaskedVendor: 'Apple Inc.',
            unmaskedRenderer: 'Apple M1',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'mac_apple_m2',
            vendor: 'Google Inc. (Apple)',
            renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)',
            unmaskedVendor: 'Apple Inc.',
            unmaskedRenderer: 'Apple M2',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'mac_apple_m3',
            vendor: 'Google Inc. (Apple)',
            renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)',
            unmaskedVendor: 'Apple Inc.',
            unmaskedRenderer: 'Apple M3',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'mac_apple_m4',
            vendor: 'Google Inc. (Apple)',
            renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)',
            unmaskedVendor: 'Apple Inc.',
            unmaskedRenderer: 'Apple M4',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'mac_intel_iris',
            vendor: 'Google Inc. (Intel)',
            renderer: 'Intel Iris OpenGL Engine',
            unmaskedVendor: 'Intel Inc.',
            unmaskedRenderer: 'Intel Iris OpenGL Engine',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'mac_intel_uhd_630',
            vendor: 'Google Inc. (Intel)',
            renderer: 'Intel UHD Graphics 630 OpenGL Engine',
            unmaskedVendor: 'Intel Inc.',
            unmaskedRenderer: 'Intel UHD Graphics 630 OpenGL Engine',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'mac_amd_pro_560x',
            vendor: 'ATI Technologies Inc.',
            renderer: 'AMD Radeon Pro 560X OpenGL Engine',
            unmaskedVendor: 'ATI Technologies Inc.',
            unmaskedRenderer: 'AMD Radeon Pro 560X OpenGL Engine',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'mac_amd_pro_5500m',
            vendor: 'ATI Technologies Inc.',
            renderer: 'AMD Radeon Pro 5500M OpenGL Engine',
            unmaskedVendor: 'ATI Technologies Inc.',
            unmaskedRenderer: 'AMD Radeon Pro 5500M OpenGL Engine',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        }
    ],
    linux: [
        {
            id: 'linux_mesa_intel_620',
            vendor: 'Intel Open Source Technology Center',
            renderer: 'Mesa Intel(R) UHD Graphics 620 (KBL GT2)',
            unmaskedVendor: 'Intel Open Source Technology Center',
            unmaskedRenderer: 'Mesa Intel(R) UHD Graphics 620 (KBL GT2)',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'linux_mesa_intel_xe',
            vendor: 'Intel Open Source Technology Center',
            renderer: 'Mesa Intel(R) Xe Graphics (TGL GT2)',
            unmaskedVendor: 'Intel Open Source Technology Center',
            unmaskedRenderer: 'Mesa Intel(R) Xe Graphics (TGL GT2)',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'linux_nvidia_1650',
            vendor: 'NVIDIA Corporation',
            renderer: 'NVIDIA GeForce GTX 1650/PCIe/SSE2',
            unmaskedVendor: 'NVIDIA Corporation',
            unmaskedRenderer: 'NVIDIA GeForce GTX 1650/PCIe/SSE2',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'linux_nvidia_3060',
            vendor: 'NVIDIA Corporation',
            renderer: 'NVIDIA GeForce RTX 3060/PCIe/SSE2',
            unmaskedVendor: 'NVIDIA Corporation',
            unmaskedRenderer: 'NVIDIA GeForce RTX 3060/PCIe/SSE2',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'linux_nvidia_4090',
            vendor: 'NVIDIA Corporation',
            renderer: 'NVIDIA GeForce RTX 4090/PCIe/SSE2',
            unmaskedVendor: 'NVIDIA Corporation',
            unmaskedRenderer: 'NVIDIA GeForce RTX 4090/PCIe/SSE2',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'linux_mesa_amd_6600',
            vendor: 'X.Org',
            renderer: 'AMD Radeon RX 6600 XT (radeonsi, navi23, LLVM 17.0.6, DRM 3.57, 6.8.0)',
            unmaskedVendor: 'X.Org',
            unmaskedRenderer: 'AMD Radeon RX 6600 XT (radeonsi, navi23, LLVM 17.0.6, DRM 3.57, 6.8.0)',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'linux_mesa_amd_6800',
            vendor: 'X.Org',
            renderer: 'AMD Radeon RX 6800 XT (radeonsi, navi21, LLVM 17.0.6, DRM 3.57, 6.8.0)',
            unmaskedVendor: 'X.Org',
            unmaskedRenderer: 'AMD Radeon RX 6800 XT (radeonsi, navi21, LLVM 17.0.6, DRM 3.57, 6.8.0)',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'linux_mesa_amd',
            vendor: 'X.Org',
            renderer: 'AMD Radeon RX 6600 XT (radeonsi, navi23, LLVM 17.0.6, DRM 3.57, 6.8.0)',
            unmaskedVendor: 'X.Org',
            unmaskedRenderer: 'AMD Radeon RX 6600 XT (radeonsi, navi23, LLVM 17.0.6, DRM 3.57, 6.8.0)',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        },
        {
            id: 'linux_mesa_intel',
            vendor: 'Intel Open Source Technology Center',
            renderer: 'Mesa Intel(R) UHD Graphics 620 (KBL GT2)',
            unmaskedVendor: 'Intel Open Source Technology Center',
            unmaskedRenderer: 'Mesa Intel(R) UHD Graphics 620 (KBL GT2)',
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        }
    ]
};

function sanitizeProfileId(input, fallback = 'profile') {
    const clean = String(input || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
    return clean || fallback;
}

function inferWebglVendorMeta(renderer) {
    const value = String(renderer || '');
    const lower = value.toLowerCase();
    if (lower.includes('apple')) return { vendor: 'Google Inc. (Apple)', unmaskedVendor: 'Apple Inc.' };
    if (lower.includes('nvidia')) return { vendor: 'Google Inc. (NVIDIA)', unmaskedVendor: 'NVIDIA Corporation' };
    if (lower.includes('intel')) return { vendor: 'Google Inc. (Intel)', unmaskedVendor: 'Intel Inc.' };
    if (lower.includes('amd') || lower.includes('radeon') || lower.includes('ati')) return { vendor: 'Google Inc. (AMD)', unmaskedVendor: 'ATI Technologies Inc.' };
    if (lower.includes('mesa') || lower.includes('x.org')) return { vendor: 'X.Org', unmaskedVendor: 'X.Org' };
    return { vendor: 'Google Inc.', unmaskedVendor: 'Google Inc.' };
}

function inferWebglRuntimeBucket(renderer) {
    const value = String(renderer || '').toLowerCase();
    if (value.includes('direct3d')) return 'windows';
    if (value.includes('metal') || value.includes('apple')) return 'mac';
    if (value.includes('mesa') || value.includes('x.org') || value.includes('opengl')) return 'linux';

    if (process.platform === 'win32') return 'windows';
    if (process.platform === 'darwin') return 'mac';
    return 'linux';
}

function buildExternalWebglProfile(renderer, index) {
    const meta = inferWebglVendorMeta(renderer);
    const bucket = inferWebglRuntimeBucket(renderer);
    return {
        bucket,
        profile: {
            id: `ext_${bucket}_${sanitizeProfileId(renderer).slice(0, 48)}_${index}`,
            vendor: meta.vendor,
            renderer,
            unmaskedVendor: meta.unmaskedVendor,
            unmaskedRenderer: renderer,
            version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        }
    };
}

function augmentWebglCatalogFromExternalDataset() {
    const datasetDir = ['Virtual', 'Browser'].join('');
    const candidates = [
        path.resolve(process.cwd(), `${datasetDir}/server/src/utils/webgl.json`),
        path.resolve(__dirname, `../../${datasetDir}/server/src/utils/webgl.json`),
        path.resolve(__dirname, `../../../${datasetDir}/server/src/utils/webgl.json`)
    ];

    const sourcePath = candidates.find(p => fs.existsSync(p));
    if (!sourcePath) return;

    try {
        const list = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
        if (!Array.isArray(list) || list.length === 0) return;

        const existing = new Set(
            [...WEBGL_CATALOG.windows, ...WEBGL_CATALOG.mac, ...WEBGL_CATALOG.linux]
                .map(item => String(item.renderer || '').trim())
                .filter(Boolean)
        );

        list.forEach((renderer, idx) => {
            const cleanRenderer = String(renderer || '').trim();
            if (!cleanRenderer || existing.has(cleanRenderer)) return;
            const { bucket, profile } = buildExternalWebglProfile(cleanRenderer, idx + 1);
            if (!WEBGL_CATALOG[bucket]) return;
            WEBGL_CATALOG[bucket].push(profile);
            existing.add(cleanRenderer);
        });
    } catch (err) {
        void err;
    }
}

augmentWebglCatalogFromExternalDataset();

function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function generateCanvasSafeNoiseSeed() {
    // A sparse probe canvas is used by font detectors. Select a random seed
    // whose hit count stays low enough not to split fallback font groups.
    for (let attempt = 0; attempt < 32; attempt += 1) {
        const candidate = randInt(1000, 9999999);
        if (isStableCanvasNoiseSeed(candidate)) return candidate;
    }
    return 9535147;
}

function getRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}

function asNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
}

function resolveRuntimePlatform() {
    const platform = os.platform();
    if (platform === 'win32') return 'windows';
    if (platform === 'darwin') return 'mac';
    return 'linux';
}

function getPlatformValues(runtimePlatform) {
    if (runtimePlatform === 'windows') {
        return {
            navigatorPlatform: 'Win32',
            uaPlatformToken: 'Windows NT 10.0; Win64; x64',
            uaMetadataPlatform: 'Windows',
            platformVersion: '10.0.0',
            architecture: 'x86',
            bitness: '64'
        };
    }

    if (runtimePlatform === 'mac') {
        return {
            navigatorPlatform: 'MacIntel',
            uaPlatformToken: 'Macintosh; Intel Mac OS X 10_15_7',
            uaMetadataPlatform: 'macOS',
            platformVersion: '13.0.0',
            architecture: 'x86',
            bitness: '64'
        };
    }

    return {
        navigatorPlatform: 'Linux x86_64',
        uaPlatformToken: 'X11; Linux x86_64',
        uaMetadataPlatform: 'Linux',
        platformVersion: '6.0.0',
        architecture: 'x86',
        bitness: '64'
    };
}

function resolveBrowserType() {
    return BROWSER_TYPES[0];
}

function resolveUaMode(mode) {
    return mode === 'none' ? 'none' : 'spoof';
}

function resolveBrowserMajorVersion(major) {
    // 内核主版本固定时，UA 主版本一律跟随内核，忽略历史数据里残留的其他版本号，
    // 避免「UA 声明 147、实际跑 150」这种特性集与 UA 不一致的暴露点。
    if (KERNEL_MAJOR_VERSION) return KERNEL_MAJOR_VERSION;
    const parsed = asNumber(major);
    if (parsed && parsed >= 100 && parsed <= 200) return Math.floor(parsed);
    return getRandom(BROWSER_MAJOR_VERSIONS);
}

function resolveBrowserFullVersion(fullVersion, majorVersion) {
    if (KERNEL_VERSION && Number(majorVersion) === KERNEL_VERSION.major) {
        // 同一内核的完整版本号只有一种真实取值，随机化 patch 号反而制造不一致
        return KERNEL_VERSION.fullVersion;
    }
    if (typeof fullVersion === 'string' && /^\d+\.\d+\.\d+\.\d+$/.test(fullVersion.trim())) {
        const normalized = fullVersion.trim();
        if (Number(normalized.split('.')[0]) === Number(majorVersion)) {
            return normalized;
        }
    }
    const known = BROWSER_FULL_VERSION_BY_MAJOR[String(majorVersion)];
    if (Array.isArray(known) && known.length > 0) {
        return getRandom(known);
    }
    return `${majorVersion}.0.0.0`;
}

function mapBrowserMajorToUtls(majorVersion) {
    if (majorVersion >= 134) return 'chrome';
    if (majorVersion >= 128) return 'randomized';
    if (majorVersion >= 123) return 'hellorandomizednoalpn';
    return 'chrome';
}

function resolveTlsClientHello(value, browserType, majorVersion, uaMode) {
    if (uaMode === 'none') return 'none';
    return mapBrowserMajorToUtls(majorVersion);
}

function buildBrowserBrands(majorVersion, fullVersion) {
    const browserBrand = 'Google Chrome';
    const brands = [
        { brand: 'Not.A/Brand', version: '99' },
        { brand: 'Chromium', version: String(majorVersion) },
        { brand: browserBrand, version: String(majorVersion) }
    ];

    return {
        brands,
        fullVersionList: [
            { brand: 'Not.A/Brand', version: '99.0.0.0' },
            { brand: 'Chromium', version: fullVersion },
            { brand: browserBrand, version: fullVersion }
        ]
    };
}

function buildUserAgent(majorVersion, uaPlatformToken) {
    return `Mozilla/5.0 (${uaPlatformToken}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${majorVersion}.0.0.0 Safari/537.36`;
}

function isNoLanguageOverrideValue(value) {
    const normalized = String(value || '').trim().toLowerCase();
    return normalized === 'none' ||
        normalized === 'do not modify' ||
        normalized === 'do not modify (browser default)' ||
        normalized === 'no change (browser default)';
}

function normalizeLanguages(language, languages) {
    if (isNoLanguageOverrideValue(language)) return [];
    if (Array.isArray(languages) && languages.length > 0) {
        return languages.filter(Boolean).map(v => String(v));
    }

    if (typeof language === 'string' && language && language !== 'auto') {
        const shortLang = language.split('-')[0];
        return shortLang && shortLang !== language ? [language, shortLang] : [language];
    }

    return ['en-US', 'en'];
}

function resolveScreen(screen, width, height) {
    if (screen && asNumber(screen.width) && asNumber(screen.height)) {
        return {
            width: Math.floor(asNumber(screen.width)),
            height: Math.floor(asNumber(screen.height))
        };
    }

    if (asNumber(width) && asNumber(height)) {
        return {
            width: Math.floor(asNumber(width)),
            height: Math.floor(asNumber(height))
        };
    }

    const randomRes = getRandom(RESOLUTIONS);
    return { width: randomRes.w, height: randomRes.h };
}

function getWebglProfilesByRuntime(runtimePlatform) {
    if (runtimePlatform === 'windows') return WEBGL_CATALOG.windows;
    if (runtimePlatform === 'mac') return WEBGL_CATALOG.mac;
    return WEBGL_CATALOG.linux;
}

const WEBGL_PROFILE_PREFIXES_BY_PLATFORM = {
    windows: ['win_', 'ext_windows_'],
    mac: ['mac_', 'ext_mac_'],
    linux: ['linux_', 'ext_linux_']
};

function matchesRuntimeProfilePrefix(runtimePlatform, profileId) {
    const normalizedId = String(profileId || '');
    if (!normalizedId || normalizedId === 'custom') return true;
    const prefixes = WEBGL_PROFILE_PREFIXES_BY_PLATFORM[runtimePlatform] || [];
    return prefixes.some(prefix => normalizedId.startsWith(prefix));
}

function shouldKeepExplicitWebgl(runtimePlatform, explicitWebgl, requestedEntry, requestedProfile) {
    if (!explicitWebgl || typeof explicitWebgl !== 'object') return false;
    if (requestedEntry && explicitWebgl.profileId !== requestedEntry.id) return false;
    if (explicitWebgl.disabled === true) return !requestedProfile || requestedProfile === 'custom';
    if (inferWebglRuntimeBucket(explicitWebgl.renderer) !== runtimePlatform) return false;
    return matchesRuntimeProfilePrefix(runtimePlatform, explicitWebgl.profileId);
}

function selectRuntimeWebglProfile(runtimeCatalog, noiseSeed) {
    const seed = asNumber(noiseSeed);
    if (seed !== null) return runtimeCatalog[Math.abs(Math.floor(seed)) % runtimeCatalog.length];
    return getRandom(runtimeCatalog);
}

function resolveWebglProfile(runtimePlatform, requestedProfile, explicitWebgl, noiseSeed) {
    if (requestedProfile === 'none') {
        return {
            profileId: 'none',
            disabled: true
        };
    }

    const runtimeCatalog = getWebglProfilesByRuntime(runtimePlatform);
    const requestedEntry = runtimeCatalog.find(item => item.id === requestedProfile) || null;

    if (shouldKeepExplicitWebgl(runtimePlatform, explicitWebgl, requestedEntry, requestedProfile)) {
        return {
            profileId: explicitWebgl.profileId || requestedProfile || 'custom',
            disabled: !!explicitWebgl.disabled,
            vendor: explicitWebgl.vendor || 'Google Inc.',
            renderer: explicitWebgl.renderer || 'ANGLE (Unknown GPU)',
            unmaskedVendor: explicitWebgl.unmaskedVendor || explicitWebgl.vendor || 'Google Inc.',
            unmaskedRenderer: explicitWebgl.unmaskedRenderer || explicitWebgl.renderer || 'ANGLE (Unknown GPU)',
            version: explicitWebgl.version || 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
            shadingLanguageVersion: explicitWebgl.shadingLanguageVersion || 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)'
        };
    }

    const selected = requestedEntry || selectRuntimeWebglProfile(runtimeCatalog, noiseSeed);

    return {
        profileId: selected.id,
        vendor: selected.vendor,
        renderer: selected.renderer,
        unmaskedVendor: selected.unmaskedVendor,
        unmaskedRenderer: selected.unmaskedRenderer,
        version: selected.version,
        shadingLanguageVersion: selected.shadingLanguageVersion
    };
}

function buildSecChUa(brands) {
    if (!Array.isArray(brands) || brands.length === 0) return '';
    return brands.map(item => `"${item.brand}";v="${item.version}"`).join(', ');
}

function stableAudioNoiseFromOptions(options = {}, resolvedNoiseSeed = null) {
    const seedValue = asNumber(resolvedNoiseSeed) ?? asNumber(options?.noiseSeed);
    const identity = String(options?.profileId || options?.environmentId || options?.profileName || '');
    const source = seedValue !== null
        ? (identity ? `${identity}:${seedValue}` : `seed:${seedValue}`)
        : (identity || `${resolveRuntimePlatform()}:${generateCanvasSafeNoiseSeed()}`);
    let hash = 2166136261;
    for (let index = 0; index < source.length; index += 1) {
        hash ^= source.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return (((hash >>> 0) + 1) / 0x100000000) * 0.000001;
}

function generateFingerprint(options = {}) {
    const runtimePlatform = resolveRuntimePlatform();
    const platformValues = getPlatformValues(runtimePlatform);
    const uaMode = resolveUaMode(options.uaMode);
    const resolvedNoiseSeed = asNumber(options.noiseSeed) || generateCanvasSafeNoiseSeed();

    const resolvedBrowserType = resolveBrowserType();
    const resolvedBrowserMajorVersion = resolveBrowserMajorVersion(options.browserMajorVersion);
    const resolvedBrowserFullVersion = resolveBrowserFullVersion(options.browserFullVersion, resolvedBrowserMajorVersion);
    const browserType = uaMode === 'none' ? null : resolvedBrowserType;
    const browserMajorVersion = uaMode === 'none' ? null : resolvedBrowserMajorVersion;
    const browserFullVersion = uaMode === 'none' ? null : resolvedBrowserFullVersion;

    const brandInfo = buildBrowserBrands(resolvedBrowserMajorVersion, resolvedBrowserFullVersion);
    const defaultUaMetadata = {
        brands: brandInfo.brands,
        fullVersionList: brandInfo.fullVersionList,
        mobile: false,
        platform: platformValues.uaMetadataPlatform,
        platformVersion: platformValues.platformVersion,
        architecture: platformValues.architecture,
        bitness: platformValues.bitness,
        model: '',
        wow64: false,
        uaFullVersion: resolvedBrowserFullVersion
    };

    const screen = resolveScreen(options.screen, options.resW, options.resH);
    const leaveLanguageUnmodified = isNoLanguageOverrideValue(options.language);
    const hasLanguageOverride = typeof options.language === 'string' &&
        options.language &&
        options.language !== 'auto' &&
        !leaveLanguageUnmodified;
    const language = hasLanguageOverride ? options.language : (leaveLanguageUnmodified ? 'none' : 'auto');
    const languages = hasLanguageOverride ? normalizeLanguages(language, options.languages) : [];

    const webgl = resolveWebglProfile(runtimePlatform, options.webglProfile || options.webglProfileId, options.webgl, resolvedNoiseSeed);
    const tlsClientHello = resolveTlsClientHello(options.tlsClientHello, resolvedBrowserType, resolvedBrowserMajorVersion, uaMode);
    const userAgentMetadata = uaMode === 'none' ? null : defaultUaMetadata;
    const userAgent = uaMode === 'none'
        ? null
        : buildUserAgent(resolvedBrowserMajorVersion, platformValues.uaPlatformToken);

    const fingerprint = {
        uaMode,
        platform: platformValues.navigatorPlatform,
        screen,
        window: { ...screen },
        language,
        languages,
        hardwareConcurrency: asNumber(options.hardwareConcurrency) || getRandom([4, 8, 12, 16]),
        deviceMemory: asNumber(options.deviceMemory) || getRandom([2, 4, 8, 16]),
        canvasNoise: options.canvasNoise || {
            r: randInt(-5, 5),
            g: randInt(-5, 5),
            b: randInt(-5, 5),
            a: randInt(-5, 5)
        },
        audioNoise: typeof options.audioNoise === 'number' ? options.audioNoise : stableAudioNoiseFromOptions(options, resolvedNoiseSeed),
        noiseSeed: resolvedNoiseSeed,
        timezone: options.timezone || 'America/Los_Angeles',
        city: options.city || null,
        geolocation: options.geolocation || null,
        browserType,
        browserMajorVersion,
        browserFullVersion,
        userAgent,
        userAgentMetadata,
        secChUa: userAgentMetadata ? buildSecChUa(userAgentMetadata.brands) : '',
        tlsClientHello,
        webgl,
        webglProfile: webgl?.profileId || 'none'
    };

    return fingerprint;
}

function getInjectScript(fp, profileName, watermarkStyle, options = {}) {
    if (options && options.nativeFingerprintEngine === true) {
        return getWatermarkScript(profileName, watermarkStyle);
    }
    const normalizedFp = generateFingerprint(fp || {});
    const fpJson = JSON.stringify(normalizedFp);
    const stableAudioNoiseSource = applyStableAudioNoise.toString();
    const stableWebglReadPixelsNoiseSource = applyStableWebglReadPixelsNoise.toString();
    const stableCanvasNoiseSource = applyStableCanvasNoise.toString();
    const stableMediaDeviceSelectorSource = selectStableMediaDevices.toString();
    const stableVoiceSelectorSource = selectStableVoices.toString();
    const safeProfileName = (profileName || 'Profile').replace(/[<>"'&]/g, '');
    const style = watermarkStyle === 'banner' || watermarkStyle === 'enhanced' ? watermarkStyle : 'off';

    return `
    (function() {
        try {
            const fp = ${fpJson};
            const isGoogleAuthPage = (() => {
                const isAuthHost = (host) => {
                    const value = String(host || '').toLowerCase();
                    return value === 'accounts.google.com' ||
                        value.endsWith('.accounts.google.com') ||
                        value === 'accounts.youtube.com' ||
                        value.endsWith('.accounts.youtube.com');
                };
                try {
                    const host = String(location.hostname || '').toLowerCase();
                    const path = String(location.pathname || '').toLowerCase();
                    if (isAuthHost(host)) return true;
                    if ((host === 'www.google.com' || host === 'google.com') && path.startsWith('/recaptcha/')) return true;
                } catch (e) { }
                try {
                    const ancestors = location.ancestorOrigins;
                    if (ancestors && typeof ancestors.length === 'number') {
                        for (let i = 0; i < ancestors.length; i += 1) {
                            try {
                                if (isAuthHost(new URL(ancestors[i]).hostname)) return true;
                            } catch (e) { }
                        }
                    }
                } catch (e) { }
                try {
                    if (document.referrer && isAuthHost(new URL(document.referrer).hostname)) return true;
                } catch (e) { }
                return false;
            })();
            if (isGoogleAuthPage) return;

            const applyWebglReadPixelsNoise = ${stableWebglReadPixelsNoiseSource};

            const nativeFunctionStrings = new WeakMap();
            const originalFunctionToString = Function.prototype.toString;
            const originalToStringDescriptor = Object.getOwnPropertyDescriptor(Function.prototype, 'toString');
            const patchedFunctionToString = ({
                toString() {
                    try {
                        if (typeof this !== 'function') return Reflect.apply(originalFunctionToString, this, []);
                        if (nativeFunctionStrings.has(this)) return nativeFunctionStrings.get(this);
                        return Reflect.apply(originalFunctionToString, this, []);
                    } catch (error) {
                        if (error && typeof Error.captureStackTrace === 'function') {
                            try {
                                Error.captureStackTrace(error, patchedFunctionToString);
                            } catch (captureError) { }
                        }
                        throw error;
                    }
                }
            }).toString;
            Object.defineProperty(patchedFunctionToString, 'length', { value: 0, configurable: true });
            nativeFunctionStrings.set(
                patchedFunctionToString,
                Reflect.apply(originalFunctionToString, originalFunctionToString, [])
            );
            try {
                Object.defineProperty(Function.prototype, 'toString', {
                    ...originalToStringDescriptor,
                    value: patchedFunctionToString
                });
            } catch (e) { }

            const makeNative = (func, name, original) => {
                const resolvedName = typeof original === 'function' && typeof original.name === 'string'
                    ? original.name
                    : String(name || '');
                const resolvedLength = typeof original === 'function' && Number.isFinite(original.length)
                    ? original.length
                    : func.length;
                try {
                    Object.defineProperty(func, 'name', { value: resolvedName, configurable: true });
                    Object.defineProperty(func, 'length', { value: resolvedLength, configurable: true });
                } catch (e) { }
                let nativeStr = 'function ' + resolvedName + '() { [native code] }';
                if (typeof original === 'function') {
                    try {
                        nativeStr = Reflect.apply(originalFunctionToString, original, []);
                    } catch (e) { }
                }
                nativeFunctionStrings.set(func, nativeStr);
                return func;
            };

            const installPrototypeMethod = (target, key, implementation, fallbackName) => {
                if (!target) return implementation;
                let descriptor = null;
                try {
                    descriptor = Object.getOwnPropertyDescriptor(target, key);
                } catch (e) { }
                const original = descriptor && typeof descriptor.value === 'function' ? descriptor.value : undefined;
                const wrapped = makeNative(implementation, fallbackName || key, original);
                try {
                    Object.defineProperty(target, key, {
                        value: wrapped,
                        configurable: descriptor ? descriptor.configurable : true,
                        enumerable: descriptor ? descriptor.enumerable : false,
                        writable: descriptor ? descriptor.writable : true
                    });
                } catch (e) { }
                return wrapped;
            };

            const defineValueGetter = (target, key, value, nativeName, expectedProto, arrayPolicy) => {
                if (!target) return;
                try {
                    const descriptor = Object.getOwnPropertyDescriptor(target, key);
                    const getterLabel = String(nativeName || key);
                    const getterKey = getterLabel.indexOf('get ') === 0 ? getterLabel : 'get ' + getterLabel;
                    const getter = ({
                        [getterKey]() {
                            if (descriptor && typeof descriptor.get === 'function') {
                                try {
                                    Reflect.apply(descriptor.get, this, []);
                                } catch (invocationError) {
                                    if (invocationError && typeof Error.captureStackTrace === 'function') {
                                        try {
                                            Error.captureStackTrace(invocationError, getter);
                                        } catch (captureError) { }
                                    }
                                    throw invocationError;
                                }
                            } else if (expectedProto && !(this instanceof expectedProto)) {
                                const receiverError = new TypeError('Illegal invocation');
                                if (typeof Error.captureStackTrace === 'function') {
                                    try {
                                        Error.captureStackTrace(receiverError, getter);
                                    } catch (captureError) { }
                                }
                                throw receiverError;
                            }
                            if (arrayPolicy === 'frozen' && Array.isArray(value)) return Object.freeze(value.slice());
                            if (arrayPolicy === 'clone' && Array.isArray(value)) {
                                return value.map(item => (item && typeof item === 'object' ? { ...item } : item));
                            }
                            return value;
                        }
                    })[getterKey];
                    const wrappedGetter = makeNative(getter, getterKey, descriptor && descriptor.get);
                    Object.defineProperty(target, key, {
                        get: wrappedGetter,
                        configurable: descriptor ? descriptor.configurable : true,
                        enumerable: descriptor ? descriptor.enumerable : true
                    });
                } catch (e) { }
            };

            const enableUaSpoof = fp.uaMode !== 'none';
            const enableWebglSpoof = !!(fp.webgl && !fp.webgl.disabled && fp.webglProfile !== 'none');

            // --- 1. Basic automation markers cleanup ---
            try {
                const cdcRegex = /cdc_[a-zA-Z0-9]+/;
                Object.keys(window).forEach((key) => {
                    if (cdcRegex.test(key)) {
                        try { delete window[key]; } catch (e) { }
                    }
                });
                ['$cdc_asdjflasutopfhvcZLmcfl_', '$chrome_asyncScriptInfo', 'callPhantom', 'webdriver'].forEach((k) => {
                    if (window[k]) {
                        try { delete window[k]; } catch (e) { }
                    }
                });
                if (!window.chrome) {
                    Object.defineProperty(window, 'chrome', {
                        value: {
                            app: {
                                isInstalled: false,
                                InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
                                RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' }
                            },
                            runtime: {
                                OnInstalledReason: { CHROME_UPDATE: 'chrome_update', INSTALL: 'install', SHARED_MODULE_UPDATE: 'shared_module_update', UPDATE: 'update' },
                                PlatformArch: { ARM: 'arm', ARM64: 'arm64', X86_32: 'x86-32', X86_64: 'x86-64' },
                                PlatformOs: { ANDROID: 'android', CROS: 'cros', LINUX: 'linux', MAC: 'mac', OPENBSD: 'openbsd', WIN: 'win' }
                            }
                        },
                        configurable: false,
                        enumerable: true,
                        writable: true
                    });
                }
            } catch (e) { }

            // --- 2. Screen and hardware fingerprint ---
            if (fp.screen && fp.screen.width && fp.screen.height) {
                const devicePixelRatioValue = Number(window.devicePixelRatio) > 0 ? Number(window.devicePixelRatio) : 1;
                const nativeScreenWidth = Number(screen.width || 0);
                const nativeScreenHeight = Number(screen.height || 0);
                const rawScreenWidth = Number(fp.screen.width);
                const rawScreenHeight = Number(fp.screen.height);
                const scaledScreenWidth = devicePixelRatioValue > 1 ? Math.round(rawScreenWidth / devicePixelRatioValue) : rawScreenWidth;
                const scaledScreenHeight = devicePixelRatioValue > 1 ? Math.round(rawScreenHeight / devicePixelRatioValue) : rawScreenHeight;
                const shouldUseScaledScreenSize = devicePixelRatioValue > 1 &&
                    scaledScreenWidth >= 1024 &&
                    scaledScreenHeight >= 640;
                const screenWidth = shouldUseScaledScreenSize ? scaledScreenWidth : rawScreenWidth;
                const screenHeight = shouldUseScaledScreenSize ? scaledScreenHeight : rawScreenHeight;

                if (screenWidth !== nativeScreenWidth || screenHeight !== nativeScreenHeight) {
                    const availWidthInset = Math.max(0, Number(screen.width || 0) - Number(screen.availWidth || 0));
                    const availHeightInset = Math.max(0, Number(screen.height || 0) - Number(screen.availHeight || 0));
                    const targetScreenWidth = Math.max(screenWidth, 800, Number(window.outerWidth || 0));
                    const targetScreenHeight = Math.max(screenHeight, 600, Number(window.outerHeight || 0));
                    const screenPrototype = window.Screen?.prototype || Object.getPrototypeOf(screen);
                    defineValueGetter(screenPrototype, 'width', targetScreenWidth, 'get width');
                    defineValueGetter(screenPrototype, 'height', targetScreenHeight, 'get height');
                    defineValueGetter(screenPrototype, 'availWidth', Math.max(0, targetScreenWidth - availWidthInset), 'get availWidth');
                    defineValueGetter(screenPrototype, 'availHeight', Math.max(0, targetScreenHeight - availHeightInset), 'get availHeight');
                }
            }

            if (fp.hardwareConcurrency) {
                defineValueGetter(Navigator.prototype, 'hardwareConcurrency', fp.hardwareConcurrency, 'get hardwareConcurrency');
            }

            if (fp.deviceMemory) {
                defineValueGetter(Navigator.prototype, 'deviceMemory', fp.deviceMemory, 'get deviceMemory');
            }

            // --- 3. UA and User-Agent Client Hints spoof ---
            const targetUa = (enableUaSpoof && fp.userAgent) ? fp.userAgent : navigator.userAgent;
            const targetMeta = fp.userAgentMetadata || {};
            const targetPlatform = fp.platform || navigator.platform;

            if (enableUaSpoof) {
                defineValueGetter(Navigator.prototype, 'userAgent', targetUa, 'get userAgent');
                defineValueGetter(Navigator.prototype, 'appVersion', targetUa.startsWith('Mozilla/') ? targetUa.slice('Mozilla/'.length) : targetUa, 'get appVersion');
                defineValueGetter(Navigator.prototype, 'platform', targetPlatform, 'get platform');
                defineValueGetter(Navigator.prototype, 'vendor', 'Google Inc.', 'get vendor');

                const uaDataSnapshot = {
                    brands: Array.isArray(targetMeta.brands) ? targetMeta.brands : [],
                    mobile: !!targetMeta.mobile,
                    platform: targetMeta.platform || (targetPlatform.includes('Mac') ? 'macOS' : (targetPlatform.includes('Win') ? 'Windows' : 'Linux'))
                };

                const highEntropyValues = {
                    architecture: targetMeta.architecture || 'x86',
                    bitness: targetMeta.bitness || '64',
                    model: targetMeta.model || '',
                    platformVersion: targetMeta.platformVersion || '10.0.0',
                    uaFullVersion: targetMeta.uaFullVersion || fp.browserFullVersion || '',
                    wow64: !!targetMeta.wow64,
                    fullVersionList: Array.isArray(targetMeta.fullVersionList) ? targetMeta.fullVersionList : []
                };

                const buildUaDataPayload = (hints) => {
                    const payload = {
                        brands: uaDataSnapshot.brands.map(item => (item && typeof item === 'object' ? { ...item } : item)),
                        mobile: uaDataSnapshot.mobile,
                        platform: uaDataSnapshot.platform
                    };
                    if (Array.isArray(hints)) {
                        hints.forEach((hint) => {
                            if (Object.prototype.hasOwnProperty.call(highEntropyValues, hint)) {
                                const hintValue = highEntropyValues[hint];
                                payload[hint] = Array.isArray(hintValue)
                                    ? hintValue.map(item => (item && typeof item === 'object' ? { ...item } : item))
                                    : hintValue;
                            }
                        });
                    }
                    return payload;
                };

                const nativeUaDataPrototype = self.NavigatorUAData && self.NavigatorUAData.prototype;

                if (nativeUaDataPrototype && navigator.userAgentData) {
                    defineValueGetter(nativeUaDataPrototype, 'brands', uaDataSnapshot.brands, 'get brands', null, 'clone');
                    defineValueGetter(nativeUaDataPrototype, 'mobile', uaDataSnapshot.mobile, 'get mobile');
                    defineValueGetter(nativeUaDataPrototype, 'platform', uaDataSnapshot.platform, 'get platform');

                    installPrototypeMethod(nativeUaDataPrototype, 'getHighEntropyValues', ({
                        getHighEntropyValues(hints) {
                            if (!(this instanceof self.NavigatorUAData)) throw new TypeError('Illegal invocation');
                            return Promise.resolve(buildUaDataPayload(hints));
                        }
                    }).getHighEntropyValues, 'getHighEntropyValues');

                    installPrototypeMethod(nativeUaDataPrototype, 'toJSON', ({
                        toJSON() {
                            if (!(this instanceof self.NavigatorUAData)) throw new TypeError('Illegal invocation');
                            return buildUaDataPayload();
                        }
                    }).toJSON, 'toJSON');
                } else {
                    const uaDataFallback = {
                        brands: uaDataSnapshot.brands.map(item => (item && typeof item === 'object' ? { ...item } : item)),
                        mobile: uaDataSnapshot.mobile,
                        platform: uaDataSnapshot.platform,
                        getHighEntropyValues: makeNative(({
                            async getHighEntropyValues(hints) {
                                return buildUaDataPayload(hints);
                            }
                        }).getHighEntropyValues, 'getHighEntropyValues'),
                        toJSON: makeNative(({
                            toJSON() {
                                return buildUaDataPayload();
                            }
                        }).toJSON, 'toJSON')
                    };
                    defineValueGetter(Navigator.prototype, 'userAgentData', uaDataFallback, 'get userAgentData');
                }
            }

            // --- 4. Geolocation ---
            if (fp.geolocation && typeof fp.geolocation.latitude === 'number' && typeof fp.geolocation.longitude === 'number') {
                const latitude = fp.geolocation.latitude;
                const longitude = fp.geolocation.longitude;
                const accuracy = fp.geolocation.accuracy || (500 + Math.floor(Math.random() * 1000));

                const buildPosition = () => ({
                    coords: {
                        latitude: latitude + (Math.random() - 0.5) * 0.0003,
                        longitude: longitude + (Math.random() - 0.5) * 0.0003,
                        accuracy,
                        altitude: null,
                        altitudeAccuracy: null,
                        heading: null,
                        speed: null
                    },
                    timestamp: Date.now()
                });

                const geolocationPrototype = window.Geolocation && window.Geolocation.prototype;

                try {
                    if (geolocationPrototype && navigator.geolocation) {
                        installPrototypeMethod(geolocationPrototype, 'getCurrentPosition', ({
                            getCurrentPosition(success, error, options) {
                                if (!(this instanceof window.Geolocation)) throw new TypeError('Illegal invocation');
                                const position = buildPosition();
                                setTimeout(() => {
                                    if (typeof success === 'function') success(position);
                                }, 12);
                            }
                        }).getCurrentPosition, 'getCurrentPosition');

                        installPrototypeMethod(geolocationPrototype, 'watchPosition', ({
                            watchPosition(success, error, options) {
                                if (!(this instanceof window.Geolocation)) throw new TypeError('Illegal invocation');
                                const position = buildPosition();
                                setTimeout(() => {
                                    if (typeof success === 'function') success(position);
                                }, 12);
                                return Math.floor(Math.random() * 10000) + 1;
                            }
                        }).watchPosition, 'watchPosition');

                        installPrototypeMethod(geolocationPrototype, 'clearWatch', ({
                            clearWatch(watchId) {
                                if (!(this instanceof window.Geolocation)) throw new TypeError('Illegal invocation');
                                return undefined;
                            }
                        }).clearWatch, 'clearWatch');
                    }
                } catch (e) { }
            }

            // --- 5. Canvas and Audio noise ---
            try {
                const applyCanvasNoise = ${stableCanvasNoiseSource};
                const originalImageDataReaders = new WeakMap();
                const patched2DContextPrototypes = new WeakSet();

                const patch2DContextPrototype = (contextPrototype) => {
                    if (!contextPrototype || patched2DContextPrototypes.has(contextPrototype)) return;
                    const originalGetImageData = contextPrototype.getImageData;
                    if (typeof originalGetImageData !== 'function') return;
                    originalImageDataReaders.set(contextPrototype, originalGetImageData);

                    installPrototypeMethod(contextPrototype, 'getImageData', ({
                        getImageData(x, y, w, h) {
                            const imageData = originalGetImageData.apply(this, arguments);
                            const canvas = this && this.canvas;
                            applyCanvasNoise(
                                imageData.data,
                                imageData.width,
                                imageData.height,
                                fp.noiseSeed,
                                fp.canvasNoise,
                                x,
                                y,
                                canvas && canvas.width ? canvas.width : imageData.width
                            );
                            return imageData;
                        }
                    }).getImageData, 'getImageData');
                    patched2DContextPrototypes.add(contextPrototype);
                };

                patch2DContextPrototype(window.CanvasRenderingContext2D && window.CanvasRenderingContext2D.prototype);
                patch2DContextPrototype(window.OffscreenCanvasRenderingContext2D && window.OffscreenCanvasRenderingContext2D.prototype);

                const noiseCanvasCopy = (sourceCanvas, createCanvas, getContext) => {
                    const width = Math.max(0, Number(sourceCanvas && sourceCanvas.width) || 0);
                    const height = Math.max(0, Number(sourceCanvas && sourceCanvas.height) || 0);
                    if (!width || !height) return null;

                    const copy = createCanvas(width, height);
                    const context = getContext(copy);
                    if (!context) return null;
                    context.drawImage(sourceCanvas, 0, 0);

                    const contextPrototype = Object.getPrototypeOf(context);
                    const originalGetImageData = originalImageDataReaders.get(contextPrototype) || contextPrototype.getImageData;
                    if (typeof originalGetImageData !== 'function') return null;
                    const imageData = originalGetImageData.call(context, 0, 0, width, height);
                    applyCanvasNoise(imageData.data, width, height, fp.noiseSeed, fp.canvasNoise, 0, 0, width);
                    context.putImageData(imageData, 0, 0);
                    return copy;
                };

                if (window.HTMLCanvasElement && window.HTMLCanvasElement.prototype) {
                    const canvasPrototype = window.HTMLCanvasElement.prototype;
                    const originalGetContext = canvasPrototype.getContext;
                    const originalToDataURL = canvasPrototype.toDataURL;
                    const originalToBlob = canvasPrototype.toBlob;
                    const createHtmlCanvasCopy = (width, height) => {
                        const copy = document.createElement('canvas');
                        copy.width = width;
                        copy.height = height;
                        return copy;
                    };
                    const getHtmlCanvasContext = (canvas) => originalGetContext.call(canvas, '2d', { willReadFrequently: true });

                    if (typeof originalToDataURL === 'function') {
                        installPrototypeMethod(canvasPrototype, 'toDataURL', ({
                            toDataURL() {
                                try {
                                    const copy = noiseCanvasCopy(this, createHtmlCanvasCopy, getHtmlCanvasContext);
                                    if (copy) return originalToDataURL.apply(copy, arguments);
                                } catch (e) { }
                                return originalToDataURL.apply(this, arguments);
                            }
                        }).toDataURL, 'toDataURL');
                    }

                    if (typeof originalToBlob === 'function') {
                        installPrototypeMethod(canvasPrototype, 'toBlob', ({
                            toBlob() {
                                try {
                                    const copy = noiseCanvasCopy(this, createHtmlCanvasCopy, getHtmlCanvasContext);
                                    if (copy) return originalToBlob.apply(copy, arguments);
                                } catch (e) { }
                                return originalToBlob.apply(this, arguments);
                            }
                        }).toBlob, 'toBlob');
                    }
                }

                if (window.OffscreenCanvas && window.OffscreenCanvas.prototype) {
                    const offscreenPrototype = window.OffscreenCanvas.prototype;
                    const originalOffscreenGetContext = offscreenPrototype.getContext;
                    const originalConvertToBlob = offscreenPrototype.convertToBlob;
                    if (typeof originalOffscreenGetContext === 'function' && typeof originalConvertToBlob === 'function') {
                        installPrototypeMethod(offscreenPrototype, 'convertToBlob', ({
                            convertToBlob() {
                                try {
                                    const copy = noiseCanvasCopy(
                                        this,
                                        (width, height) => new OffscreenCanvas(width, height),
                                        (canvas) => originalOffscreenGetContext.call(canvas, '2d', { willReadFrequently: true })
                                    );
                                    if (copy) return originalConvertToBlob.apply(copy, arguments);
                                } catch (e) { }
                                return originalConvertToBlob.apply(this, arguments);
                            }
                        }).convertToBlob, 'convertToBlob');
                    }
                }
            } catch (e) { }

            try {
                const originalGetChannelData = AudioBuffer.prototype.getChannelData;
                const seenAudioChannels = new WeakSet();
                const applyAudioNoise = ${stableAudioNoiseSource};
                installPrototypeMethod(AudioBuffer.prototype, 'getChannelData', ({
                    getChannelData(channel) {
                        const results = originalGetChannelData.apply(this, arguments);
                        if (!seenAudioChannels.has(results)) {
                            seenAudioChannels.add(results);
                            applyAudioNoise(results, fp.noiseSeed, fp.audioNoise, channel);
                        }
                        return results;
                    }
                }).getChannelData, 'getChannelData');
            } catch (e) { }

            try {
                const speechInstance = window.speechSynthesis;
                const speechPrototype = (window.SpeechSynthesis && window.SpeechSynthesis.prototype) ||
                    (speechInstance && Object.getPrototypeOf(speechInstance));
                const originalGetVoices = speechPrototype && speechPrototype.getVoices;
                if (typeof originalGetVoices === 'function') {
                    const chooseVoices = ${stableVoiceSelectorSource};
                    const targetVoiceLanguage = fp.language && fp.language !== 'none' && fp.language !== 'auto'
                        ? fp.language
                        : navigator.language;
                    installPrototypeMethod(speechPrototype, 'getVoices', ({
                        getVoices() {
                            const voices = originalGetVoices.apply(this, arguments);
                            return chooseVoices(voices, fp.noiseSeed, targetVoiceLanguage);
                        }
                    }).getVoices, 'getVoices');
                }
            } catch (e) { }

            try {
                const mediaDevices = navigator.mediaDevices;
                const mediaDevicesPrototype = (window.MediaDevices && window.MediaDevices.prototype) ||
                    (mediaDevices && Object.getPrototypeOf(mediaDevices));
                const originalEnumerateDevices = mediaDevicesPrototype && mediaDevicesPrototype.enumerateDevices;
                if (typeof originalEnumerateDevices === 'function') {
                    const chooseMediaDevices = ${stableMediaDeviceSelectorSource};
                    installPrototypeMethod(mediaDevicesPrototype, 'enumerateDevices', ({
                        async enumerateDevices() {
                            const devices = await originalEnumerateDevices.apply(this, arguments);
                            return chooseMediaDevices(devices, fp.noiseSeed);
                        }
                    }).enumerateDevices, 'enumerateDevices');
                }
            } catch (e) { }

            const webglInfo = fp.webgl || {};

            // --- 7. WebGL spoof ---
            if (enableWebglSpoof || enableUaSpoof) {
            const patchedWebglPrototypes = new WeakSet();
            const patchedContextFactories = new WeakSet();
            const debugExt = {
                UNMASKED_VENDOR_WEBGL: 37445,
                UNMASKED_RENDERER_WEBGL: 37446
            };
            const deriveWebglCaps = () => {
                const renderer = String(webglInfo.unmaskedRenderer || webglInfo.renderer || '').toLowerCase();
                const vendor = String(webglInfo.unmaskedVendor || webglInfo.vendor || '').toLowerCase();
                const isApple = renderer.includes('apple') || vendor.includes('apple');
                const isNvidia = renderer.includes('nvidia') || vendor.includes('nvidia');
                const isAmd = renderer.includes('amd') || renderer.includes('radeon') || vendor.includes('ati');
                const isIntel = renderer.includes('intel') || vendor.includes('intel');
                const coreRenderer = String(webglInfo.renderer || '').toLowerCase();
                const isDirect3D11 = renderer.includes('direct3d') || renderer.includes('d3d11') ||
                    coreRenderer.includes('direct3d') || coreRenderer.includes('d3d11');

                let textureSize = 16384;
                let renderbufferSize = 16384;
                let vertexUniforms = 1024;
                let fragmentUniforms = 1024;
                let varyingVectors = 30;
                let vertexAttribs = 16;

                if (isApple || isNvidia || isAmd) {
                    textureSize = 32768;
                    renderbufferSize = 32768;
                    vertexUniforms = 4096;
                    fragmentUniforms = 2048;
                    varyingVectors = 32;
                } else if (isIntel) {
                    textureSize = 16384;
                    renderbufferSize = 16384;
                    vertexUniforms = 2048;
                    fragmentUniforms = 1024;
                    varyingVectors = 30;
                }

                if (isDirect3D11) {
                    textureSize = Math.min(textureSize, 16384);
                    renderbufferSize = Math.min(renderbufferSize, 16384);
                }

                return {
                    3379: textureSize, // MAX_TEXTURE_SIZE
                    34076: textureSize, // MAX_CUBE_MAP_TEXTURE_SIZE
                    34024: renderbufferSize, // MAX_RENDERBUFFER_SIZE
                    34921: vertexAttribs, // MAX_VERTEX_ATTRIBS
                    34930: 16, // MAX_TEXTURE_IMAGE_UNITS
                    35660: 16, // MAX_VERTEX_TEXTURE_IMAGE_UNITS
                    35661: 32, // MAX_COMBINED_TEXTURE_IMAGE_UNITS
                    36347: vertexUniforms, // MAX_VERTEX_UNIFORM_VECTORS
                    36348: varyingVectors, // MAX_VARYING_VECTORS
                    36349: fragmentUniforms, // MAX_FRAGMENT_UNIFORM_VECTORS
                    3386: new Int32Array([textureSize, textureSize]), // MAX_VIEWPORT_DIMS
                    33901: new Float32Array([1, 1024]), // ALIASED_POINT_SIZE_RANGE
                    33902: new Float32Array([1, 1]), // ALIASED_LINE_WIDTH_RANGE
                    34852: 8, // MAX_DRAW_BUFFERS
                    36063: 8 // MAX_COLOR_ATTACHMENTS
                };
            };
            const webglCaps = deriveWebglCaps();
            const cloneCapValue = (value) => {
                if (value instanceof Int32Array) return new Int32Array(value);
                if (value instanceof Float32Array) return new Float32Array(value);
                if (Array.isArray(value)) return value.slice();
                return value;
            };

            const hookWebGLPrototype = (proto) => {
                if (!proto || patchedWebglPrototypes.has(proto)) return;
                try {
                    const originalGetParameter = proto.getParameter;
                    const originalGetExtension = proto.getExtension;
                    const originalGetSupportedExtensions = proto.getSupportedExtensions;

                    installPrototypeMethod(proto, 'getParameter', ({
                        getParameter(param) {
                            if (param === 37445) return webglInfo.unmaskedVendor || webglInfo.vendor || 'Google Inc.';
                            if (param === 37446) return webglInfo.unmaskedRenderer || webglInfo.renderer || 'ANGLE (Unknown GPU)';
                            if (param === 7936) return webglInfo.vendor || 'Google Inc.';
                            if (param === 7937) return webglInfo.renderer || 'ANGLE (Unknown GPU)';
                            if (param === 7938) return webglInfo.version || 'WebGL 1.0 (OpenGL ES 2.0 Chromium)';
                            if (param === 35724) return webglInfo.shadingLanguageVersion || 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)';
                            if (Object.prototype.hasOwnProperty.call(webglCaps, param)) return cloneCapValue(webglCaps[param]);
                            return originalGetParameter.apply(this, arguments);
                        }
                    }).getParameter, 'getParameter');

                    installPrototypeMethod(proto, 'getExtension', ({
                        getExtension(name) {
                            if (name === 'WEBGL_debug_renderer_info') return debugExt;
                            return originalGetExtension.apply(this, arguments);
                        }
                    }).getExtension, 'getExtension');

                    if (originalGetSupportedExtensions) {
                        installPrototypeMethod(proto, 'getSupportedExtensions', ({
                            getSupportedExtensions() {
                                const list = originalGetSupportedExtensions.apply(this, arguments) || [];
                                if (Array.isArray(list) && !list.includes('WEBGL_debug_renderer_info')) {
                                    return list.concat(['WEBGL_debug_renderer_info']);
                                }
                                return list;
                            }
                        }).getSupportedExtensions, 'getSupportedExtensions');
                    }

                    const originalReadPixels = proto.readPixels;
                    if (typeof originalReadPixels === 'function') {
                        installPrototypeMethod(proto, 'readPixels', ({
                            readPixels() {
                                const readResult = originalReadPixels.apply(this, arguments);
                                try {
                                    const pixelTarget = arguments[6];
                                    const isByteView = pixelTarget &&
                                        typeof pixelTarget === 'object' &&
                                        (pixelTarget instanceof Uint8Array || pixelTarget instanceof Uint8ClampedArray);
                                    if (isByteView) {
                                        const sampleWidth = Math.trunc(Number(arguments[2]) || 0);
                                        const sampleHeight = Math.trunc(Number(arguments[3]) || 0);
                                        const pixelOffset = typeof arguments[7] === 'number' ? Math.trunc(arguments[7]) : 0;
                                        const availableLength = pixelTarget.byteLength - pixelOffset;
                                        if (sampleWidth > 0 && sampleHeight > 0 && availableLength >= 4) {
                                            const byteLength = Math.min(sampleWidth * sampleHeight * 4, availableLength);
                                            const pixelView = new Uint8Array(pixelTarget.buffer, pixelTarget.byteOffset + pixelOffset, byteLength);
                                            applyWebglReadPixelsNoise(pixelView, sampleWidth, sampleHeight, fp.noiseSeed);
                                        }
                                    }
                                } catch (e) { }
                                return readResult;
                            }
                        }).readPixels, 'readPixels');
                    }
                    patchedWebglPrototypes.add(proto);
                } catch (e) { }
            };

            const patchContextIfNeeded = (context) => {
                if (!context || typeof context !== 'object') return context;
                try {
                    hookWebGLPrototype(Object.getPrototypeOf(context));
                } catch (e) { }
                return context;
            };

            const hookCanvasContextFactory = (canvasProto) => {
                if (!canvasProto || !canvasProto.getContext || patchedContextFactories.has(canvasProto)) return;
                try {
                    const originalGetContext = canvasProto.getContext;
                    installPrototypeMethod(canvasProto, 'getContext', ({
                        getContext(type) {
                            const context = originalGetContext.apply(this, arguments);
                            const name = String(type || '').toLowerCase();
                            if (name === 'webgl' || name === 'experimental-webgl' || name === 'webgl2') {
                                return patchContextIfNeeded(context);
                            }
                            return context;
                        }
                    }).getContext, 'getContext');
                    patchedContextFactories.add(canvasProto);
                } catch (e) { }
            };

            if (enableWebglSpoof) {
                hookWebGLPrototype(window.WebGLRenderingContext && window.WebGLRenderingContext.prototype);
                hookWebGLPrototype(window.WebGL2RenderingContext && window.WebGL2RenderingContext.prototype);
                hookCanvasContextFactory(window.HTMLCanvasElement && window.HTMLCanvasElement.prototype);
                hookCanvasContextFactory(window.OffscreenCanvas && window.OffscreenCanvas.prototype);
            }

            // --- 7.1 WebGPU metadata alignment ---
            // Some detectors compare WebGL renderer with WebGPU adapter info.
            // Preserve native info prototypes, capabilities and device behavior.
            const patchGpuAdapter = (gpuObj) => {
                if (!gpuObj || typeof gpuObj.requestAdapter !== 'function') return;
                try {
                    const rendererText = String(webglInfo.unmaskedRenderer || webglInfo.renderer || '');
                    const vendorText = String(webglInfo.unmaskedVendor || webglInfo.vendor || '');
                    const lowerRenderer = rendererText.toLowerCase();
                    const lowerVendor = vendorText.toLowerCase();

                    const guessVendor = () => {
                        if (lowerVendor.includes('apple') || lowerRenderer.includes('apple')) return 'Apple';
                        if (lowerVendor.includes('nvidia') || lowerRenderer.includes('nvidia')) return 'NVIDIA';
                        if (lowerVendor.includes('intel') || lowerRenderer.includes('intel')) return 'Intel';
                        if (lowerVendor.includes('amd') || lowerVendor.includes('ati') || lowerRenderer.includes('amd') || lowerRenderer.includes('radeon')) return 'AMD';
                        return vendorText || 'Unknown';
                    };

                    const adapterInfoOverrides = Object.freeze({
                        vendor: guessVendor(),
                        architecture: guessVendor(),
                        device: rendererText || 'Generic GPU',
                        description: rendererText || 'Generic GPU Adapter'
                    });

                    const originalRequestAdapter = gpuObj.requestAdapter.bind(gpuObj);
                    const adapterProxies = new WeakMap();
                    const adapterInfoProxies = new WeakMap();
                    const wrapAdapterInfo = (info) => {
                        if (!info || typeof info !== 'object') return info;
                        if (adapterInfoProxies.has(info)) return adapterInfoProxies.get(info);
                        const proxy = new Proxy(info, {
                            get(target, prop) {
                                if (Object.prototype.hasOwnProperty.call(adapterInfoOverrides, prop)) {
                                    return adapterInfoOverrides[prop];
                                }
                                const value = Reflect.get(target, prop, target);
                                return typeof value === 'function' ? value.bind(target) : value;
                            }
                        });
                        adapterInfoProxies.set(info, proxy);
                        return proxy;
                    };
                    const wrapAdapter = (adapter) => {
                        if (!adapter || typeof adapter !== 'object') return adapter;
                        if (adapterProxies.has(adapter)) return adapterProxies.get(adapter);
                        const boundMethods = new Map();
                        let requestAdapterInfoWrapper = null;
                        const proxy = new Proxy(adapter, {
                            get(target, prop, receiver) {
                                if (prop === 'requestAdapterInfo') {
                                    const original = Reflect.get(target, prop, target);
                                    if (typeof original !== 'function') return original;
                                    if (!requestAdapterInfoWrapper) {
                                        requestAdapterInfoWrapper = makeNative(({
                                            async requestAdapterInfo() {
                                                const info = await original.apply(target, arguments);
                                                return wrapAdapterInfo(info);
                                            }
                                        }).requestAdapterInfo, 'requestAdapterInfo', original);
                                    }
                                    return requestAdapterInfoWrapper;
                                }
                                if (prop === 'info') return wrapAdapterInfo(Reflect.get(target, prop, target));
                                const value = Reflect.get(target, prop, target);
                                if (typeof value !== 'function') return value;
                                if (!boundMethods.has(prop)) boundMethods.set(prop, value.bind(target));
                                return boundMethods.get(prop);
                            }
                        });
                        adapterProxies.set(adapter, proxy);
                        return proxy;
                    };

                    const hookedRequestAdapter = ({
                        async requestAdapter(options) {
                            const adapter = await originalRequestAdapter(options);
                            return wrapAdapter(adapter);
                        }
                    }).requestAdapter;

                    try {
                        installPrototypeMethod(Object.getPrototypeOf(gpuObj), 'requestAdapter', hookedRequestAdapter, 'requestAdapter');
                    } catch (e) {
                        gpuObj.requestAdapter = makeNative(hookedRequestAdapter, 'requestAdapter');
                    }
                } catch (e) { }
            };

            if (enableWebglSpoof) {
                patchGpuAdapter(navigator.gpu);
            }

            }


            // --- 9. Watermark ---
            if (window.self !== window.top) return;
            const watermarkStyle = '${style}';

            function createWatermark() {
                try {
                    if (watermarkStyle === 'off') return;
                    if (window.__geekezWatermarkDismissedForDocument__) return;
                    if (document.getElementById('geekez-watermark')) return;
                    if (!document.body) {
                        setTimeout(createWatermark, 50);
                        return;
                    }

                    if (watermarkStyle === 'banner') {
                        const banner = document.createElement('div');
                        banner.id = 'geekez-watermark';
                        banner.style.cssText = 'position: fixed; bottom: 0; left: 0; right: 0; background: linear-gradient(135deg, rgba(102, 126, 234, 0.5), rgba(118, 75, 162, 0.5)); backdrop-filter: blur(10px); color: white; padding: 5px 20px; text-align: center; font-size: 12px; font-weight: 500; z-index: 2147483647; box-shadow: 0 -2px 10px rgba(0,0,0,0.1); display: flex; align-items: center; justify-content: center; gap: 8px; font-family: monospace;';

                        const icon = document.createElement('span');
                        icon.textContent = '🔹';

                        const text = document.createElement('span');
                        text.textContent = '环境：${safeProfileName}';

                        const closeBtn = document.createElement('button');
                        closeBtn.textContent = '×';
                        closeBtn.style.cssText = 'position: absolute; right: 10px; background: rgba(255,255,255,0.2); border: none; color: white; width: 20px; height: 20px; border-radius: 50%; cursor: pointer; font-size: 16px; line-height: 1;';
                        closeBtn.onclick = function() {
                            window.__geekezWatermarkDismissedForDocument__ = true;
                            if (banner.parentNode) banner.parentNode.removeChild(banner);
                        };

                        banner.appendChild(icon);
                        banner.appendChild(text);
                        banner.appendChild(closeBtn);
                        document.body.appendChild(banner);
                    } else {
                        const watermark = document.createElement('div');
                        watermark.id = 'geekez-watermark';
                        watermark.style.cssText = 'position: fixed; bottom: 16px; right: 16px; background: linear-gradient(135deg, rgba(102, 126, 234, 0.5), rgba(118, 75, 162, 0.5)); backdrop-filter: blur(10px); color: white; padding: 10px 16px; border-radius: 8px; font-size: 15px; font-weight: 600; z-index: 2147483647; pointer-events: none; user-select: none; box-shadow: 0 4px 15px rgba(102, 126, 234, 0.4); display: flex; align-items: center; gap: 8px; font-family: monospace; animation: geekez-pulse 2s ease-in-out infinite;';

                        const icon = document.createElement('span');
                        icon.textContent = '🎯';
                        icon.style.cssText = 'font-size: 18px; animation: geekez-rotate 3s linear infinite;';

                        const text = document.createElement('span');
                        text.textContent = '${safeProfileName}';

                        watermark.appendChild(icon);
                        watermark.appendChild(text);
                        document.body.appendChild(watermark);

                        if (!document.getElementById('geekez-watermark-styles')) {
                            const styleNode = document.createElement('style');
                            styleNode.id = 'geekez-watermark-styles';
                            styleNode.textContent = '@keyframes geekez-pulse { 0%, 100% { box-shadow: 0 4px 15px rgba(102, 126, 234, 0.4); } 50% { box-shadow: 0 4px 25px rgba(102, 126, 234, 0.6); } } @keyframes geekez-rotate { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }';
                            document.head.appendChild(styleNode);
                        }
                    }
                } catch (e) { }
            }

            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', createWatermark);
            } else {
                createWatermark();
            }
        } catch (e) {
            console.error('FP Error', e);
        }
    })();
    `;
}

function getWatermarkScript(profileName, watermarkStyle) {
    const safeProfileName = (profileName || 'Profile').replace(/[<>"'&]/g, '');
    const style = watermarkStyle === 'banner' || watermarkStyle === 'enhanced' ? watermarkStyle : 'off';

    if (style === 'off') {
        return `
        (function() {
            try {
                if (window.self !== window.top) return;
                const watermark = document.getElementById('geekez-watermark');
                if (watermark && watermark.parentNode) {
                    watermark.parentNode.removeChild(watermark);
                }
            } catch (e) { }
        })();
        `;
    }

    return `
    (function() {
        try {
            if (window.self !== window.top) return;
            const isGoogleAuthPage = (() => {
                const isAuthHost = (host) => {
                    const value = String(host || '').toLowerCase();
                    return value === 'accounts.google.com' ||
                        value.endsWith('.accounts.google.com') ||
                        value === 'accounts.youtube.com' ||
                        value.endsWith('.accounts.youtube.com');
                };
                try {
                    const host = String(location.hostname || '').toLowerCase();
                    const path = String(location.pathname || '').toLowerCase();
                    if (isAuthHost(host)) return true;
                    if ((host === 'www.google.com' || host === 'google.com') && path.startsWith('/recaptcha/')) return true;
                } catch (e) { }
                try {
                    const ancestors = location.ancestorOrigins;
                    if (ancestors && typeof ancestors.length === 'number') {
                        for (let i = 0; i < ancestors.length; i += 1) {
                            try {
                                if (isAuthHost(new URL(ancestors[i]).hostname)) return true;
                            } catch (e) { }
                        }
                    }
                } catch (e) { }
                try {
                    if (document.referrer && isAuthHost(new URL(document.referrer).hostname)) return true;
                } catch (e) { }
                return false;
            })();
            if (isGoogleAuthPage) return;
            if (window.__geekezWatermarkBootstrapped__) return;
            window.__geekezWatermarkBootstrapped__ = true;

            const watermarkStyle = ${JSON.stringify(style)};
            const profileLabel = ${JSON.stringify(safeProfileName)};

            function ensureStyleNode() {
                try {
                    if (document.getElementById('geekez-watermark-styles')) return;
                    const styleNode = document.createElement('style');
                    styleNode.id = 'geekez-watermark-styles';
                    styleNode.textContent = '@keyframes geekez-pulse { 0%, 100% { box-shadow: 0 4px 15px rgba(102, 126, 234, 0.4); } 50% { box-shadow: 0 4px 25px rgba(102, 126, 234, 0.6); } } @keyframes geekez-rotate { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }';
                    (document.head || document.documentElement).appendChild(styleNode);
                } catch (e) { }
            }

            function createWatermark() {
                try {
                    if (window.__geekezWatermarkDismissedForDocument__) return;
                    if (document.getElementById('geekez-watermark')) return;
                    if (!document.body) {
                        setTimeout(createWatermark, 50);
                        return;
                    }

                    ensureStyleNode();

                    if (watermarkStyle === 'banner') {
                        const banner = document.createElement('div');
                        banner.id = 'geekez-watermark';
                        banner.style.cssText = 'position: fixed; bottom: 0; left: 0; right: 0; background: linear-gradient(135deg, rgba(102, 126, 234, 0.5), rgba(118, 75, 162, 0.5)); backdrop-filter: blur(10px); color: white; padding: 5px 20px; text-align: center; font-size: 12px; font-weight: 500; z-index: 2147483647; box-shadow: 0 -2px 10px rgba(0,0,0,0.1); display: flex; align-items: center; justify-content: center; gap: 8px; font-family: monospace;';

                        const icon = document.createElement('span');
                        icon.textContent = '🔹';

                        const text = document.createElement('span');
                        text.textContent = '环境：' + profileLabel;

                        const closeBtn = document.createElement('button');
                        closeBtn.textContent = '×';
                        closeBtn.style.cssText = 'position: absolute; right: 10px; background: rgba(255,255,255,0.2); border: none; color: white; width: 20px; height: 20px; border-radius: 50%; cursor: pointer; font-size: 16px; line-height: 1;';
                        closeBtn.onclick = function() {
                            window.__geekezWatermarkDismissedForDocument__ = true;
                            if (banner.parentNode) banner.parentNode.removeChild(banner);
                        };

                        banner.appendChild(icon);
                        banner.appendChild(text);
                        banner.appendChild(closeBtn);
                        document.body.appendChild(banner);
                        return;
                    }

                    const watermark = document.createElement('div');
                    watermark.id = 'geekez-watermark';
                    watermark.style.cssText = 'position: fixed; bottom: 16px; right: 16px; background: linear-gradient(135deg, rgba(102, 126, 234, 0.5), rgba(118, 75, 162, 0.5)); backdrop-filter: blur(10px); color: white; padding: 10px 16px; border-radius: 8px; font-size: 15px; font-weight: 600; z-index: 2147483647; pointer-events: none; user-select: none; box-shadow: 0 4px 15px rgba(102, 126, 234, 0.4); display: flex; align-items: center; gap: 8px; font-family: monospace; animation: geekez-pulse 2s ease-in-out infinite;';

                    const icon = document.createElement('span');
                    icon.textContent = '🎯';
                    icon.style.cssText = 'font-size: 18px; animation: geekez-rotate 3s linear infinite;';

                    const text = document.createElement('span');
                    text.textContent = profileLabel;

                    watermark.appendChild(icon);
                    watermark.appendChild(text);
                    document.body.appendChild(watermark);
                } catch (e) { }
            }

            function scheduleWatermark() {
                if (document.readyState === 'loading') {
                    document.addEventListener('DOMContentLoaded', createWatermark, { once: true });
                } else {
                    createWatermark();
                }
                setTimeout(createWatermark, 250);
                setTimeout(createWatermark, 1000);
            }

            scheduleWatermark();

            try {
                const observer = new MutationObserver(() => {
                    if (!document.getElementById('geekez-watermark')) {
                        createWatermark();
                    }
                });
                observer.observe(document.documentElement || document, { childList: true, subtree: true });
            } catch (e) { }
        } catch (e) { }
    })();
    `;
}

export { generateFingerprint, getInjectScript, getWatermarkScript };
