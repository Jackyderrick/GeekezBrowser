import { ref } from 'vue';

export function resolveSystemLanguage(locale) {
    return /^zh(?:[-_]|$)/i.test(String(locale || '').trim()) ? 'cn' : 'en';
}

export function resolveConfiguredLanguage(language, systemLocale) {
    if (language === 'cn' || language === 'en') return language;
    if (systemLocale === 'cn' || systemLocale === 'en') return systemLocale;
    return resolveSystemLanguage(systemLocale);
}

export const activeLanguage = ref(resolveConfiguredLanguage(localStorage.getItem('geekez_lang'), navigator.language));

export function syncActiveLanguage(language) {
    const effectiveLanguage = resolveConfiguredLanguage(language, navigator.language);
    activeLanguage.value = effectiveLanguage;
    window.curLang = effectiveLanguage;
    document.documentElement.lang = effectiveLanguage === 'cn' ? 'zh-CN' : 'en';
    document.title = effectiveLanguage === 'en' ? 'Waimao Fingerprint Browser' : '外贸指纹浏览器';
    return effectiveLanguage;
}
