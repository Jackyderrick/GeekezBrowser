const fs = require('fs');
const path = require('path');

const KEPT_LOCALE_FILES = new Set(['en-us.pak', 'zh-cn.pak']);
const LOCALE_ARCHIVE_SUFFIX = '.pak';

function trimElectronLocales(localesDir) {
    const result = { localesDir: localesDir || '', kept: [], removed: [] };
    if (!localesDir || !fs.existsSync(localesDir)) return result;
    const entries = fs.readdirSync(localesDir, { withFileTypes: true });
    for (const entry of entries) {
        if (!entry.isFile()) continue;
        const loweredName = entry.name.toLowerCase();
        if (!loweredName.endsWith(LOCALE_ARCHIVE_SUFFIX)) continue;
        const localePath = path.join(localesDir, entry.name);
        if (KEPT_LOCALE_FILES.has(loweredName)) {
            result.kept.push(localePath);
            continue;
        }
        try {
            fs.unlinkSync(localePath);
        } catch (err) {
            if (!err || err.code !== 'ENOENT') throw err;
        }
        result.removed.push(localePath);
    }
    return result;
}

async function afterPack(context) {
    const appOutDir = context && context.appOutDir ? context.appOutDir : '';
    return trimElectronLocales(path.join(appOutDir, 'locales'));
}

module.exports = afterPack;
module.exports.afterPack = afterPack;
module.exports.trimElectronLocales = trimElectronLocales;
module.exports.KEPT_LOCALE_FILES = KEPT_LOCALE_FILES;
