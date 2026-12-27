import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const extract = (text, pattern) => [...text.matchAll(pattern)].map((match) => match[1]);

let checks = 0;
const check = (label, condition) => {
    assert.ok(condition, label);
    checks += 1;
};

const walkFiles = (directory, extensions) => {
    const found = [];
    const visit = (dir) => {
        for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
            const relative = path.join(dir, entry.name);
            if (entry.isDirectory()) visit(relative);
            else if (extensions.test(entry.name)) found.push(relative);
        }
    };
    visit(directory);
    return found;
};

const preload = read('src/preload/index.js');
const mainFiles = walkFiles('src/main', /\.js$/);
const rendererFiles = walkFiles('src/renderer', /\.(js|vue|ts)$/);
const mainSource = mainFiles.map(read).join('\n');
const rendererSource = rendererFiles.map(read).join('\n');

const whitelist = new Set(
    [...preload.matchAll(/allowedIpcChannels\s*=\s*new Set\(\[([\s\S]*?)\]\)/g)]
        .flatMap((match) => [...match[1].matchAll(/'([^']+)'/g)].map((value) => value[1]))
);

const mainHandles = new Set([
    ...extract(mainSource, /ipcMain\.handle\(\s*['"]([^'"]+)['"]/g),
    ...extract(mainSource, /handleChannel\(\s*['"]([^'"]+)['"]/g),
    ...extract(mainSource, /\bregister\(\s*['"]([^'"]+)['"]/g),
    ...extract(mainSource, /registerProfileCookieHandler\(\s*['"]([^'"]+)['"]/g)
]);

const rendererInvokes = new Set([
    ...extract(rendererSource, /(?:ipcService\.invoke|electronAPI\.invoke|ipcRenderer\.invoke)\(\s*['"]([^'"]+)['"]/g),
    ...extract(rendererSource, /(?:callChannel|invokeEnvelopeChannel)\(\s*['"]([^'"]+)['"]/g),
    ...extract(rendererSource, /(?:invokeRecycleBin|invokeVault)\(\s*['"][^'"]+['"]\s*,\s*['"]([^'"]+)['"]/g),
    ...extract(read('src/renderer/src/components/WebDavSettings.vue'), /\b(?:run|invoke)\(\s*['"](config-sync-[^'"]+)['"]/g)
]);

for (const channel of mainHandles) {
    check(`whitelist covers main handler: ${channel}`, whitelist.has(channel));
}
for (const channel of rendererInvokes) {
    check(`whitelist covers renderer invoke: ${channel}`, whitelist.has(channel));
}
check('main handler count covers cloud-auth, config-sync, and cookies', mainHandles.size >= 90);

const invoked = [];
const electron = {
    contextBridge: { exposeInMainWorld: (_name, api) => { exposedApi = api; } },
    ipcRenderer: {
        invoke: (channel, ...args) => {
            invoked.push({ channel, args });
            return Promise.resolve({ channel, args });
        },
        on: () => {},
        removeListener: () => {}
    }
};
let exposedApi = null;
const context = vm.createContext({
    require: (name) => {
        if (name === 'electron') return electron;
        throw new Error(name);
    }
});
vm.runInContext(preload, context);
check('preload exposes electronAPI', Boolean(exposedApi && typeof exposedApi.invoke === 'function'));
assert.throws(() => exposedApi.invoke('__illegal__'), /Unsupported IPC channel/);
checks += 1;
assert.throws(() => exposedApi.invoke('profile-status'), /Unsupported IPC channel/);
checks += 1;
assert.throws(() => exposedApi.invoke(null), /Unsupported IPC channel/);
checks += 1;

for (const channel of ['cloud-auth-login', 'cloud-auth-get-state', 'config-sync-apply', 'config-sync-preview', 'import-profile-cookies']) {
    const result = await exposedApi.invoke(channel, { ok: true });
    check(`allowed dynamic channel invokes: ${channel}`, result.channel === channel);
}

const fingerprintPath = path.join(root, 'src/main/fingerprint.js');
const fingerprintSource = fs.readFileSync(fingerprintPath, 'utf8').replace(
    /^export\s*\{([\s\S]*?)\};?\s*$/m,
    'module.exports = {$1, stableAudioNoiseFromOptions};'
);
const fpModule = { exports: {} };
const fpRequire = createRequire(fingerprintPath);
vm.runInNewContext(fingerprintSource, {
    require: fpRequire,
    module: fpModule,
    exports: fpModule.exports,
    __filename: fingerprintPath,
    __dirname: path.dirname(fingerprintPath),
    process,
    Buffer,
    console
});

const { generateFingerprint, getWatermarkScript, stableAudioNoiseFromOptions } = fpModule.exports;
const fp1 = generateFingerprint({});
const fp2 = generateFingerprint({});
check('audioNoise is finite positive number', Number.isFinite(fp1.audioNoise) && fp1.audioNoise > 0 && fp1.audioNoise <= 0.000001);
check('distinct environments produce distinct audioNoise', fp1.audioNoise !== fp2.audioNoise || fp1.noiseSeed === fp2.noiseSeed);
const fpSameSeedA = generateFingerprint({ noiseSeed: 123456 });
const fpSameSeedB = generateFingerprint({ noiseSeed: 123456 });
check('same noiseSeed yields deterministic audioNoise', fpSameSeedA.audioNoise === fpSameSeedB.audioNoise);
const fpProfileA = generateFingerprint({ profileId: 'env-a', noiseSeed: 123456 });
const fpProfileB = generateFingerprint({ profileId: 'env-b', noiseSeed: 123456 });
check('different profileId with same noiseSeed yields distinct audioNoise', fpProfileA.audioNoise !== fpProfileB.audioNoise);
const audioA = stableAudioNoiseFromOptions({ profileId: 'environment-a' });
const audioB = stableAudioNoiseFromOptions({ profileId: 'environment-a' });
const audioC = stableAudioNoiseFromOptions({ profileId: 'environment-b' });
check('stableAudioNoiseFromOptions is deterministic for same profileId', audioA === audioB);
check('stableAudioNoiseFromOptions differs across profileIds', audioA !== audioC);
const defaultWatermarkScript = getWatermarkScript('demo');
check('default watermarkStyle is off', defaultWatermarkScript.includes('removeChild') && !defaultWatermarkScript.includes('createElement') && !defaultWatermarkScript.includes('MutationObserver'));

for (const file of ['src/preload/index.js', 'src/main/fingerprint.js', 'scripts/verify-sec-preload-fp.mjs']) {
    const raw = fs.readFileSync(path.join(root, file));
    check(`UTF-8 without BOM: ${file}`, !raw.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])));
}
for (const file of ['src/preload/index.js', 'scripts/verify-sec-preload-fp.mjs']) {
    const text = read(file);
    const hasComment = text.split(/\r?\n/).some((line) => /^\s*(?:\/\/|\/\*|\*\/)/.test(line));
    check(`zero comments: ${file}`, !hasComment);
}

console.log(`PASS | verify-sec-preload-fp | channels=${whitelist.size} mainHandles=${mainHandles.size} rendererInvokes=${rendererInvokes.size} checks=${checks}`);
