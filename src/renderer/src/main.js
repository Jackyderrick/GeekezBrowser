import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { setHostPlatform, setKernelMajorVersion } from './utils/fingerprintOptions'
import { activeLanguage, syncActiveLanguage } from './utils/language'

const app = createApp(App)

syncActiveLanguage(window.curLang || activeLanguage.value)

const rawTranslate = window.t

function translateKey(key) {
    const currentLanguage = activeLanguage.value
    window.curLang = currentLanguage
    return rawTranslate ? rawTranslate(key) : key
}

window.t = translateKey
app.config.globalProperties.$t = translateKey

app.use(createPinia())
app.mount('#app')

Promise.resolve(window.electronAPI?.invoke('get-app-info'))
    .then((info) => {
        setKernelMajorVersion(info?.kernelSnapshot?.major || info?.kernelVersion?.major)
        setHostPlatform(info?.platform)
    })
    .catch(() => { })
