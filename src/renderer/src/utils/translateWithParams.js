export function translateWithParams(key, params) {
    let text = String(typeof window !== 'undefined' && window.t ? window.t(key) : key);
    Object.entries(params || {}).forEach(([name, value]) => {
        text = text.split(`{${name}}`).join(String(value));
    });
    return text;
}
