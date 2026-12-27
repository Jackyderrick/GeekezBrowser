import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const AdmZip = require('adm-zip');
const {
    resolveArchiveEntryTarget,
    readKernelMeta,
    extractKernelArchive
} = require('../src/main/kernel-manager.js');
const { createProfileRecycleBin } = require('../src/main/profile-recycle-bin.js');

let checks = 0;
const check = (label, condition) => {
    assert.ok(condition, label);
    checks += 1;
};

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-kernel-recycle-'));
try {
    const unsafeEntries = [
        '../escape',
        'nested/../../escape',
        '/absolute',
        '\\windows\\absolute',
        '\\\\server\\share\\file.exe',
        'C:/absolute',
        'C:\\absolute',
        'C:relative.exe',
        'safe/\0bad',
        ''
    ];
    for (const entry of unsafeEntries) {
        assert.throws(
            () => resolveArchiveEntryTarget(root, entry),
            (error) => error && error.code === 'KERNEL_ARCHIVE_UNSAFE',
            `unsafe archive entry should throw: ${JSON.stringify(entry)}`
        );
        checks += 1;
    }
    const validTarget = resolveArchiveEntryTarget(root, 'ungoogled/chrome.exe');
    check('valid relative entry resolves inside staging', validTarget === path.resolve(root, 'ungoogled', 'chrome.exe'));

    const traversalZipPath = path.join(root, 'traversal.zip');
    const traversalZip = new AdmZip();
    traversalZip.addFile('placeholder.txt', Buffer.from('ok'));
    traversalZip.getEntries()[0].entryName = '../escaped.txt';
    traversalZip.writeZip(traversalZipPath);
    await assert.rejects(
        () => extractKernelArchive(traversalZipPath, path.join(root, 'stage-traversal')),
        (error) => error && error.code === 'KERNEL_ARCHIVE_UNSAFE'
    );
    checks += 1;
    check('traversal zip did not escape staging', !fs.existsSync(path.join(root, 'escaped.txt')));

    const symlinkZipPath = path.join(root, 'symlink.zip');
    const symlinkZip = new AdmZip();
    symlinkZip.addFile('bin/link', Buffer.from('/etc/passwd'));
    symlinkZip.getEntries()[0].header.attr = (0o120777 << 16) >>> 0;
    symlinkZip.writeZip(symlinkZipPath);
    await assert.rejects(
        () => extractKernelArchive(symlinkZipPath, path.join(root, 'stage-symlink')),
        (error) => error && error.code === 'KERNEL_ARCHIVE_UNSAFE'
    );
    checks += 1;

    const validZipPath = path.join(root, 'valid.zip');
    const validZip = new AdmZip();
    validZip.addFile('chrome-dir/chrome.exe', Buffer.from('MZ-stub'));
    validZip.writeZip(validZipPath);
    const validStaging = path.join(root, 'stage-valid');
    await extractKernelArchive(validZipPath, validStaging);
    check('valid zip extracted inside staging', fs.readFileSync(path.join(validStaging, 'chrome-dir', 'chrome.exe'), 'utf8') === 'MZ-stub');

    const kernelDir = path.join(root, 'kernel-1');
    fs.mkdirSync(path.join(kernelDir, 'bin'), { recursive: true });
    fs.writeFileSync(path.join(kernelDir, 'bin', 'chrome.exe'), 'MZ-real');
    const externalExe = path.join(root, 'outside.exe');
    fs.writeFileSync(externalExe, 'MZ-outside');
    fs.symlinkSync(externalExe, path.join(kernelDir, 'bin', 'linked.exe'));

    const writeMeta = (relPath) => fs.writeFileSync(
        path.join(kernelDir, 'kernel-meta.json'),
        JSON.stringify({ id: 'k1', engine: 'fingerprint-chromium', version: '148.0.0.0', executableRelativePath: relPath })
    );
    for (const badRelPath of ['../outside.exe', 'C:chrome.exe', '\\abs\\chrome.exe', '.', 'bin/linked.exe', 'bin']) {
        writeMeta(badRelPath);
        check(`readKernelMeta rejects unsafe path: ${badRelPath}`, (await readKernelMeta(kernelDir)) === null);
    }
    writeMeta('bin/chrome.exe');
    const goodMeta = await readKernelMeta(kernelDir);
    check('readKernelMeta accepts valid in-root executable', Boolean(goodMeta && goodMeta.executablePath === path.resolve(kernelDir, 'bin', 'chrome.exe')));

    const outside = path.join(root, 'outside-secret.txt');
    fs.writeFileSync(outside, 'outside-intact');

    const profileADir = path.join(root, 'profile_a');
    fs.mkdirSync(profileADir, { recursive: true });
    fs.writeFileSync(path.join(profileADir, 'keep.txt'), 'keep-me');
    fs.symlinkSync(outside, path.join(profileADir, 'linked'));

    const profileBDir = path.join(root, 'profile_b');
    fs.mkdirSync(profileBDir, { recursive: true });
    fs.writeFileSync(path.join(profileBDir, 'normal.txt'), 'normal-data');

    const profilesFile = path.join(root, 'profiles.json');
    fs.writeFileSync(profilesFile, JSON.stringify([{ id: 'profile_a', name: 'A' }, { id: 'profile_b', name: 'B' }]));

    const recycle = createProfileRecycleBin({ dataPath: root, profilesFile });
    const softDeleteResult = await recycle.deleteProfile('profile_a');
    check('deleteProfile rejects symlink inside profile', softDeleteResult.success === false);
    check('outside file intact after rejected deleteProfile', fs.readFileSync(outside, 'utf8') === 'outside-intact');

    const permDeleteResult = await recycle.deleteProfilePermanent('profile_a');
    check('deleteProfilePermanent rejects symlink atomically', permDeleteResult.success === false);
    check('sibling file intact after rejected deleteProfilePermanent', fs.readFileSync(path.join(profileADir, 'keep.txt'), 'utf8') === 'keep-me');
    check('outside file intact after rejected deleteProfilePermanent', fs.readFileSync(outside, 'utf8') === 'outside-intact');

    const validDeleteResult = await recycle.deleteProfile('profile_b');
    check('deleteProfile succeeds on clean profile', validDeleteResult.success === true);
    const entryDirName = fs.readdirSync(recycle.entriesRoot)[0];
    const tamperedDataDir = path.join(recycle.entriesRoot, entryDirName, 'profile-data');
    fs.symlinkSync(outside, path.join(tamperedDataDir, 'injected-link'));

    const restoreTampered = await recycle.restoreProfile('profile_b');
    check('restoreProfile rejects tampered symlink', restoreTampered.success === false);
    const purgeTampered = await recycle.purgeProfile('profile_b');
    check('purgeProfile rejects tampered symlink', purgeTampered.success === false);
    check('outside file intact after tampered restore/purge', fs.readFileSync(outside, 'utf8') === 'outside-intact');

    const junctionRoot = path.join(root, 'junction-case');
    fs.mkdirSync(junctionRoot, { recursive: true });
    const profileCDir = path.join(junctionRoot, 'profile_c');
    fs.mkdirSync(profileCDir, { recursive: true });
    fs.writeFileSync(path.join(profileCDir, 'c.txt'), 'clean-c');
    const junctionProfilesFile = path.join(junctionRoot, 'profiles.json');
    fs.writeFileSync(junctionProfilesFile, JSON.stringify([{ id: 'profile_c', name: 'C' }]));

    let clockNow = 1700000000000;
    const purgedVaultIds = [];
    const junctionRecycle = createProfileRecycleBin({
        dataPath: junctionRoot,
        profilesFile: junctionProfilesFile,
        now: () => clockNow,
        onProfilesPurged: async (ids) => {
            purgedVaultIds.push(...ids);
            return { success: true };
        }
    });
    const deleteCResult = await junctionRecycle.deleteProfile('profile_c', { retentionDays: 1 });
    check('deleteProfile succeeds before junction tampering', deleteCResult.success === true);
    const entryCName = fs.readdirSync(junctionRecycle.entriesRoot)[0];
    const entryCDir = path.join(junctionRecycle.entriesRoot, entryCName);
    fs.rmSync(entryCDir, { recursive: true, force: true });

    const outsideVictimDir = path.join(root, 'outside-victim');
    fs.mkdirSync(path.join(outsideVictimDir, 'profile-data'), { recursive: true });
    fs.writeFileSync(path.join(outsideVictimDir, 'profile-data', 'secret.txt'), 'victim-payload');
    fs.symlinkSync(outsideVictimDir, entryCDir, process.platform === 'win32' ? 'junction' : 'dir');

    const restoreJunction = await junctionRecycle.restoreProfile('profile_c');
    check('restoreProfile rejects NTFS junction entryDir', restoreJunction.success === false);
    check('restoreProfile does not move victim data into dataPath', !fs.existsSync(path.join(junctionRoot, 'profile_c')));
    check('victim directory remains intact after junction restore rejection', fs.readFileSync(path.join(outsideVictimDir, 'profile-data', 'secret.txt'), 'utf8') === 'victim-payload');

    clockNow += 2 * 24 * 60 * 60 * 1000;
    const expiredResult = await junctionRecycle.cleanupExpired();
    check('cleanupExpired rejects tampered junction entry', expiredResult.success === false);
    check('cleanupExpired does not purge vault for tampered entry', purgedVaultIds.length === 0);
    check('victim directory remains intact after expired cleanup rejection', fs.readFileSync(path.join(outsideVictimDir, 'profile-data', 'secret.txt'), 'utf8') === 'victim-payload');

    console.log(`PASS | verify-sec-kernel-recycle | checks=${checks} skipped=0`);
} finally {
    fs.rmSync(root, { recursive: true, force: true });
}
