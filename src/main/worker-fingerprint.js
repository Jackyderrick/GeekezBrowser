const { applyStableCanvasNoise } = require('./canvas-noise');
const { applyStableWebglReadPixelsNoise } = require('./webgl-noise');

const WORKER_TARGET_TYPES = new Set(['worker', 'shared_worker', 'service_worker']);
const WORKER_URL_PATTERN = /^(?:https?:|blob:https?:|data:)/;
const BLOCKED_LANGUAGE_VALUES = new Set([
    '',
    'auto',
    'none',
    'do not modify',
    'do not modify (browser default)',
    'no change (browser default)'
]);
const BLOCKED_TIMEZONE_VALUES = new Set([
    '',
    'auto',
    'auto (ip based)',
    'auto (ip base)',
    'auto (no change)',
    'none',
    'do not modify',
    'do not modify (browser default)',
    'no change (browser default)'
]);

function normalizeWorkerLanguagePayload(language, languages) {
    const rawLanguage = String(language || '').trim();
    if (BLOCKED_LANGUAGE_VALUES.has(rawLanguage.toLowerCase())) {
        return { language: '', languages: [] };
    }

    const explicitLanguages = Array.isArray(languages) ? languages.filter(Boolean).map(value => String(value)) : [];
    if (explicitLanguages.length > 0) {
        return { language: rawLanguage, languages: explicitLanguages };
    }

    const shortLanguage = rawLanguage.split('-')[0];
    return {
        language: rawLanguage,
        languages: shortLanguage && shortLanguage !== rawLanguage ? [rawLanguage, shortLanguage] : [rawLanguage]
    };
}

function resolveWorkerTimezone(fingerprint, runtimeOverrides) {
    const candidate = String(runtimeOverrides?.timezone || fingerprint?.timezone || '').trim();
    if (BLOCKED_TIMEZONE_VALUES.has(candidate.toLowerCase())) return '';
    return candidate;
}

function resolveWorkerLanguage(fingerprint, runtimeOverrides) {
    const runtimeState = runtimeOverrides?.runtimeLanguage;
    if (runtimeState && runtimeState.enabled && runtimeState.language) {
        const languages = Array.isArray(runtimeState.languages)
            ? runtimeState.languages.filter(Boolean).map(value => String(value))
            : [];
        return {
            language: String(runtimeState.language),
            languages: languages.length > 0 ? languages : [String(runtimeState.language)],
            acceptLanguage: runtimeState.acceptLanguageOverride || languages.join(',')
        };
    }

    const normalized = normalizeWorkerLanguagePayload(fingerprint?.language, fingerprint?.languages);
    return {
        ...normalized,
        acceptLanguage: normalized.languages.join(',')
    };
}

const CDP_OVERRIDE_TIMEOUT_MS = 1500;
const CDP_EVALUATE_TIMEOUT_MS = 4000;

function raceWithTimeout(promise, timeoutMs) {
    let timerId = null;
    const timeoutPromise = new Promise((resolve, reject) => {
        timerId = setTimeout(() => reject(new Error('CDP command timeout')), timeoutMs);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timerId));
}

function getWorkerInjectScript(fp = {}) {
    const uaMode = fp.uaMode || 'none';
    const enableWebglSpoof = !!(fp.webgl && !fp.webgl.disabled && fp.webglProfile !== 'none');
    const languagePayload = normalizeWorkerLanguagePayload(fp.language, fp.languages);
    const payload = {
        uaMode,
        enableWebglSpoof,
        enableCanvasSpoof: true,
        enableLanguageSpoof: !!languagePayload.language,
        language: languagePayload.language,
        languages: languagePayload.languages,
        userAgent: fp.userAgent,
        userAgentMetadata: fp.userAgentMetadata,
        platform: fp.platform,
        hardwareConcurrency: fp.hardwareConcurrency,
        deviceMemory: fp.deviceMemory,
        noiseSeed: fp.noiseSeed,
        canvasNoise: fp.canvasNoise,
        webgl: fp.webgl
    };
    const workerPatch = function(workerPayload) {
        try {
            const applyWebglReadPixelsNoise = applyStableWebglReadPixelsNoise;

            const nativeFunctionStrings = new WeakMap();
            const originalFunctionToString = Function.prototype.toString;
            const originalToStringDescriptor = Object.getOwnPropertyDescriptor(Function.prototype, 'toString');
            const patchedFunctionToString = ({
                toString() {
                    try {
                        if (typeof this !== 'function') return Reflect.apply(originalFunctionToString, this, []);
                        if (nativeFunctionStrings.has(this)) return nativeFunctionStrings.get(this);
                        return Reflect.apply(originalFunctionToString, this, []);
                    } catch (toStringError) {
                        if (toStringError && typeof Error.captureStackTrace === 'function') {
                            try {
                                Error.captureStackTrace(toStringError, patchedFunctionToString);
                            } catch (captureError) { }
                        }
                        throw toStringError;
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

            const nav = self.navigator || {};
            const navProto = Object.getPrototypeOf(nav);
            const targetPlatform = workerPayload.platform || '';

            if (workerPayload.hardwareConcurrency) {
                defineValueGetter(navProto, 'hardwareConcurrency', workerPayload.hardwareConcurrency, 'get hardwareConcurrency');
            }
            if (workerPayload.deviceMemory) {
                defineValueGetter(navProto, 'deviceMemory', workerPayload.deviceMemory, 'get deviceMemory');
            }

            if (workerPayload.enableCanvasSpoof) try {
                const contextPrototype = self.OffscreenCanvasRenderingContext2D && self.OffscreenCanvasRenderingContext2D.prototype;
                const offscreenPrototype = self.OffscreenCanvas && self.OffscreenCanvas.prototype;
                const originalGetImageData = contextPrototype && contextPrototype.getImageData;
                const originalPutImageData = contextPrototype && contextPrototype.putImageData;
                const originalOffscreenGetContext = offscreenPrototype && offscreenPrototype.getContext;
                const originalConvertToBlob = offscreenPrototype && offscreenPrototype.convertToBlob;

                if (typeof originalGetImageData === 'function') {
                    installPrototypeMethod(contextPrototype, 'getImageData', ({
                        getImageData(x, y, w, h) {
                            const imageData = originalGetImageData.apply(this, arguments);
                            const canvas = this && this.canvas;
                            applyCanvasNoise(
                                imageData.data,
                                imageData.width,
                                imageData.height,
                                workerPayload.noiseSeed,
                                workerPayload.canvasNoise,
                                x,
                                y,
                                canvas && canvas.width ? canvas.width : imageData.width
                            );
                            return imageData;
                        }
                    }).getImageData, 'getImageData');
                }

                if (
                    typeof originalGetImageData === 'function' &&
                    typeof originalPutImageData === 'function' &&
                    typeof originalOffscreenGetContext === 'function' &&
                    typeof originalConvertToBlob === 'function'
                ) {
                    installPrototypeMethod(offscreenPrototype, 'convertToBlob', ({
                        convertToBlob() {
                            try {
                                const width = Math.max(0, Number(this && this.width) || 0);
                                const height = Math.max(0, Number(this && this.height) || 0);
                                if (width && height) {
                                    const copy = new OffscreenCanvas(width, height);
                                    const context = originalOffscreenGetContext.call(copy, '2d', { willReadFrequently: true });
                                    if (context) {
                                        context.drawImage(this, 0, 0);
                                        const imageData = originalGetImageData.call(context, 0, 0, width, height);
                                        applyCanvasNoise(
                                            imageData.data,
                                            width,
                                            height,
                                            workerPayload.noiseSeed,
                                            workerPayload.canvasNoise,
                                            0,
                                            0,
                                            width
                                        );
                                        originalPutImageData.call(context, imageData, 0, 0);
                                        return originalConvertToBlob.apply(copy, arguments);
                                    }
                                }
                            } catch (e) { }
                            return originalConvertToBlob.apply(this, arguments);
                        }
                    }).convertToBlob, 'convertToBlob');
                }
            } catch (e) { }

            const enableWorkerUaSpoof = workerPayload.uaMode !== 'none';
            if (enableWorkerUaSpoof) {
                defineValueGetter(navProto, 'userAgent', workerPayload.userAgent || nav.userAgent, 'get userAgent');
                defineValueGetter(navProto, 'appVersion', String(workerPayload.userAgent || nav.userAgent || '').replace(/^Mozilla\//, ''), 'get appVersion');
                defineValueGetter(navProto, 'platform', targetPlatform || nav.platform, 'get platform');
            }

            if (workerPayload.enableLanguageSpoof && Array.isArray(workerPayload.languages) && workerPayload.languages.length > 0) {
                defineValueGetter(navProto, 'language', workerPayload.languages[0], 'get language');
                defineValueGetter(navProto, 'languages', workerPayload.languages, 'get languages', null, 'frozen');
            }

            if (enableWorkerUaSpoof) {
                const targetMeta = workerPayload.userAgentMetadata || {};
                const uaDataSnapshot = {
                    brands: Array.isArray(targetMeta.brands) ? targetMeta.brands : [],
                    mobile: !!targetMeta.mobile,
                    platform: targetMeta.platform || (String(targetPlatform).includes('Mac') ? 'macOS' : (String(targetPlatform).includes('Win') ? 'Windows' : 'Linux'))
                };
                const highEntropyValues = {
                    architecture: targetMeta.architecture || 'x86',
                    bitness: targetMeta.bitness || '64',
                    model: targetMeta.model || '',
                    platformVersion: targetMeta.platformVersion || '10.0.0',
                    uaFullVersion: targetMeta.uaFullVersion || '',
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

                const workerUaDataPrototype = self.NavigatorUAData && self.NavigatorUAData.prototype;

                if (workerUaDataPrototype && nav.userAgentData) {
                    defineValueGetter(workerUaDataPrototype, 'brands', uaDataSnapshot.brands, 'get brands', null, 'clone');
                    defineValueGetter(workerUaDataPrototype, 'mobile', uaDataSnapshot.mobile, 'get mobile');
                    defineValueGetter(workerUaDataPrototype, 'platform', uaDataSnapshot.platform, 'get platform');

                    installPrototypeMethod(workerUaDataPrototype, 'getHighEntropyValues', ({
                        getHighEntropyValues(hints) {
                            if (!(this instanceof self.NavigatorUAData)) throw new TypeError('Illegal invocation');
                            return Promise.resolve(buildUaDataPayload(hints));
                        }
                    }).getHighEntropyValues, 'getHighEntropyValues');

                    installPrototypeMethod(workerUaDataPrototype, 'toJSON', ({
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
                    defineValueGetter(navProto, 'userAgentData', uaDataFallback, 'get userAgentData');
                }
            }

            const enableWorkerWebglSpoof = !!workerPayload.enableWebglSpoof;
            if (enableWorkerWebglSpoof) {
                const workerWebgl = workerPayload.webgl || {};
                const patchedWebglPrototypes = new WeakSet();
                const debugExt = { UNMASKED_VENDOR_WEBGL: 37445, UNMASKED_RENDERER_WEBGL: 37446 };
                const deriveWorkerCaps = () => {
                    const renderer = String(workerWebgl.unmaskedRenderer || workerWebgl.renderer || '').toLowerCase();
                    const vendor = String(workerWebgl.unmaskedVendor || workerWebgl.vendor || '').toLowerCase();
                    const isApple = renderer.includes('apple') || vendor.includes('apple');
                    const isNvidia = renderer.includes('nvidia') || vendor.includes('nvidia');
                    const isAmd = renderer.includes('amd') || renderer.includes('radeon') || vendor.includes('ati');
                    const isIntel = renderer.includes('intel') || vendor.includes('intel');
                    const coreRenderer = String(workerWebgl.renderer || '').toLowerCase();
                    const isDirect3D11 = renderer.includes('direct3d') || renderer.includes('d3d11') ||
                        coreRenderer.includes('direct3d') || coreRenderer.includes('d3d11');

                    let textureSize = 16384;
                    let renderbufferSize = 16384;
                    let vertexUniforms = 1024;
                    let fragmentUniforms = 1024;
                    let varyingVectors = 30;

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
                        3379: textureSize,
                        34076: textureSize,
                        34024: renderbufferSize,
                        34921: 16,
                        34930: 16,
                        35660: 16,
                        35661: 32,
                        36347: vertexUniforms,
                        36348: varyingVectors,
                        36349: fragmentUniforms,
                        3386: new Int32Array([textureSize, textureSize]),
                        33901: new Float32Array([1, 1024]),
                        33902: new Float32Array([1, 1]),
                        34852: 8,
                        36063: 8
                    };
                };
                const workerCaps = deriveWorkerCaps();
                const cloneWorkerCap = (value) => {
                    if (value instanceof Int32Array) return new Int32Array(value);
                    if (value instanceof Float32Array) return new Float32Array(value);
                    if (Array.isArray(value)) return value.slice();
                    return value;
                };
                const hookProto = (proto) => {
                    if (!proto || patchedWebglPrototypes.has(proto)) return;
                    try {
                        const origGetParameter = proto.getParameter;
                        const origGetExtension = proto.getExtension;
                        const origGetSupportedExtensions = proto.getSupportedExtensions;
                        const origReadPixels = proto.readPixels;

                        installPrototypeMethod(proto, 'getParameter', ({
                            getParameter(param) {
                                if (param === 37445) return workerWebgl.unmaskedVendor || workerWebgl.vendor || 'Google Inc.';
                                if (param === 37446) return workerWebgl.unmaskedRenderer || workerWebgl.renderer || 'ANGLE (Unknown GPU)';
                                if (param === 7936) return workerWebgl.vendor || 'Google Inc.';
                                if (param === 7937) return workerWebgl.renderer || 'ANGLE (Unknown GPU)';
                                if (param === 7938) return workerWebgl.version || 'WebGL 1.0 (OpenGL ES 2.0 Chromium)';
                                if (param === 35724) return workerWebgl.shadingLanguageVersion || 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)';
                                if (Object.prototype.hasOwnProperty.call(workerCaps, param)) return cloneWorkerCap(workerCaps[param]);
                                return origGetParameter.apply(this, arguments);
                            }
                        }).getParameter, 'getParameter');

                        installPrototypeMethod(proto, 'getExtension', ({
                            getExtension(name) {
                                if (name === 'WEBGL_debug_renderer_info') return debugExt;
                                return origGetExtension.apply(this, arguments);
                            }
                        }).getExtension, 'getExtension');

                        if (origGetSupportedExtensions) {
                            installPrototypeMethod(proto, 'getSupportedExtensions', ({
                                getSupportedExtensions() {
                                    const list = origGetSupportedExtensions.apply(this, arguments) || [];
                                    if (Array.isArray(list) && !list.includes('WEBGL_debug_renderer_info')) {
                                        return list.concat(['WEBGL_debug_renderer_info']);
                                    }
                                    return list;
                                }
                            }).getSupportedExtensions, 'getSupportedExtensions');
                        }

                        if (typeof origReadPixels === 'function') {
                            installPrototypeMethod(proto, 'readPixels', ({
                                readPixels() {
                                    const readResult = origReadPixels.apply(this, arguments);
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
                                                applyWebglReadPixelsNoise(pixelView, sampleWidth, sampleHeight, workerPayload.noiseSeed);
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

                hookProto(self.WebGLRenderingContext && self.WebGLRenderingContext.prototype);
                hookProto(self.WebGL2RenderingContext && self.WebGL2RenderingContext.prototype);

                if (self.OffscreenCanvas && self.OffscreenCanvas.prototype && self.OffscreenCanvas.prototype.getContext) {
                    try {
                        const origOffscreenGetContext = self.OffscreenCanvas.prototype.getContext;
                        installPrototypeMethod(self.OffscreenCanvas.prototype, 'getContext', ({
                            getContext(type) {
                                const context = origOffscreenGetContext.apply(this, arguments);
                                const name = String(type || '').toLowerCase();
                                if (name === 'webgl' || name === 'experimental-webgl' || name === 'webgl2') {
                                    try { hookProto(Object.getPrototypeOf(context)); } catch (e) { }
                                }
                                return context;
                            }
                        }).getContext, 'getContext');
                    } catch (e) { }
                }

                if (nav.gpu && typeof nav.gpu.requestAdapter === 'function') {
                    try {
                        const rendererText = String(workerWebgl.unmaskedRenderer || workerWebgl.renderer || '');
                        const vendorText = String(workerWebgl.unmaskedVendor || workerWebgl.vendor || '');
                        const adapterInfoOverrides = Object.freeze({
                            vendor: vendorText || 'Unknown',
                            architecture: vendorText || 'Unknown',
                            device: rendererText || 'Generic GPU',
                            description: rendererText || 'Generic GPU Adapter'
                        });
                        const origRequestAdapter = nav.gpu.requestAdapter.bind(nav.gpu);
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
                        const hookedRequestAdapter = ({
                            async requestAdapter(options) {
                                const adapter = await origRequestAdapter(options);
                                if (!adapter || typeof adapter !== 'object') return adapter;
                                if (adapterProxies.has(adapter)) return adapterProxies.get(adapter);
                                const boundMethods = new Map();
                                let requestAdapterInfoWrapper = null;
                                const proxy = new Proxy(adapter, {
                                    get(target, prop) {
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
                            }
                        }).requestAdapter;

                        installPrototypeMethod(Object.getPrototypeOf(nav.gpu), 'requestAdapter', hookedRequestAdapter, 'requestAdapter');
                    } catch (e) { }
                }
            }
        } catch (e) { }
    };
    return '(function() { const applyCanvasNoise = ' + applyStableCanvasNoise.toString() +
        '; const applyStableWebglReadPixelsNoise = ' + applyStableWebglReadPixelsNoise.toString() +
        '; (' + workerPatch.toString() + ')(' + JSON.stringify(payload) + '); })();';
}

async function installWorkerFingerprint(browser, fingerprint, shouldSkipUrl = () => false, runtimeOverrides = {}) {
    const root = await browser.target().createCDPSession();
    const expression = getWorkerInjectScript(fingerprint);
    const timezoneId = resolveWorkerTimezone(fingerprint, runtimeOverrides);
    const languageState = resolveWorkerLanguage(fingerprint, runtimeOverrides);
    const defaultBrowserUserAgent = typeof browser.userAgent === 'function'
        ? await browser.userAgent().catch(() => '')
        : '';
    const pending = new Set();
    const workerTypes = WORKER_TARGET_TYPES;
    const childFilter = [
        { type: 'worker' },
        { type: 'iframe' },
        { exclude: true }
    ];
    const childAttachTypes = new Set(['page', 'iframe', 'worker']);

    const buildUserAgentOverridePayload = () => {
        const metadata = fingerprint?.userAgentMetadata;
        if (fingerprint?.uaMode !== 'none' && fingerprint?.userAgent) {
            const payload = { userAgent: fingerprint.userAgent };
            if (fingerprint.platform) payload.platform = fingerprint.platform;
            if (languageState.acceptLanguage) payload.acceptLanguage = languageState.acceptLanguage;
            if (metadata && typeof metadata === 'object') {
                const cdpMetadata = { mobile: !!metadata.mobile };
                if (Array.isArray(metadata.brands)) cdpMetadata.brands = metadata.brands;
                if (Array.isArray(metadata.fullVersionList)) cdpMetadata.fullVersionList = metadata.fullVersionList;
                if (metadata.platform) cdpMetadata.platform = metadata.platform;
                if (metadata.platformVersion) cdpMetadata.platformVersion = metadata.platformVersion;
                if (metadata.architecture) cdpMetadata.architecture = metadata.architecture;
                if (metadata.model !== undefined) cdpMetadata.model = metadata.model;
                if (metadata.bitness) cdpMetadata.bitness = metadata.bitness;
                if (metadata.wow64 !== undefined) cdpMetadata.wow64 = !!metadata.wow64;
                if (metadata.uaFullVersion) cdpMetadata.fullVersion = metadata.uaFullVersion;
                payload.userAgentMetadata = cdpMetadata;
            }
            return payload;
        }
        if (languageState.language && defaultBrowserUserAgent) {
            return {
                userAgent: defaultBrowserUserAgent,
                acceptLanguage: languageState.acceptLanguage || languageState.language
            };
        }
        return null;
    };

    const applyLocaleOverride = async (session) => {
        if (!languageState.language) return;
        await raceWithTimeout(
            session.send('Emulation.setLocaleOverride', { locale: languageState.language }),
            CDP_OVERRIDE_TIMEOUT_MS
        ).catch(() => {});
    };

    const applyUserAgentOverride = async (session) => {
        const payload = buildUserAgentOverridePayload();
        if (!payload) return;
        await raceWithTimeout(
            session.send('Network.setUserAgentOverride', payload),
            CDP_OVERRIDE_TIMEOUT_MS
        ).catch(() => {});
    };

    const watch = (session, ownerId) => {
        session.on('Target.attachedToTarget', event => {
            const task = prepare(session, event, ownerId);
            pending.add(task);
            void task.finally(() => pending.delete(task));
        });
    };

    const prepare = async (parent, event, ownerId) => {
        const session = parent.connection()?.session(event.sessionId);
        if (!session) return;
        const { targetInfo, waitingForDebugger } = event;
        const nextOwnerId = ['page', 'iframe'].includes(targetInfo.type) ? targetInfo.targetId : ownerId;
        watch(session, nextOwnerId);
        const autoAttachTask = childAttachTypes.has(targetInfo.type)
            ? raceWithTimeout(
                session.send('Target.setAutoAttach', {
                    autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: childFilter
                }),
                CDP_OVERRIDE_TIMEOUT_MS
            ).catch(() => {})
            : Promise.resolve();
        try {
            if (workerTypes.has(targetInfo.type)) {
                const owner = ownerId
                    ? (await root.send('Target.getTargetInfo', { targetId: ownerId })).targetInfo
                    : targetInfo;
                const sourceUrl = targetInfo.url.replace(/^blob:/, '');
                if (!shouldSkipUrl(owner.url) && !shouldSkipUrl(sourceUrl) &&
                    WORKER_URL_PATTERN.test(targetInfo.url)) {
                    const timezoneTask = timezoneId
                        ? raceWithTimeout(
                            session.send('Emulation.setTimezoneOverride', { timezoneId }),
                            CDP_OVERRIDE_TIMEOUT_MS
                        ).catch(() => {})
                        : Promise.resolve();
                    const evaluateTask = raceWithTimeout(
                        session.send('Runtime.evaluate', { expression }),
                        CDP_EVALUATE_TIMEOUT_MS
                    );
                    const result = await evaluateTask;
                    if (result.exceptionDetails) throw new Error('Worker fingerprint initialization failed');
                    await timezoneTask;
                    await applyLocaleOverride(session);
                    await applyUserAgentOverride(session);
                }
            }
        } catch (error) {
            if (!session.detached && browser.connected) {
                console.warn('Worker fingerprint initialization failed:', error.name || 'Error');
            }
        } finally {
            await autoAttachTask;
            if (waitingForDebugger) await session.send('Runtime.runIfWaitingForDebugger').catch(() => {});
        }
    };

    watch(root);
    try {
        await root.send('Target.setAutoAttach', {
            autoAttach: true,
            waitForDebuggerOnStart: true,
            flatten: true,
            filter: [
                { type: 'page' },
                { type: 'shared_worker' },
                { type: 'service_worker' },
                { exclude: true }
            ]
        });
        while (pending.size) await Promise.all([...pending]);
    } catch (error) {
        await root.detach().catch(() => {});
        throw error;
    }
    return root;
}

module.exports = { getWorkerInjectScript, installWorkerFingerprint };
