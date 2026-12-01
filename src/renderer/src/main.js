import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { setKernelMajorVersion } from './utils/fingerprintOptions'

const app = createApp(App)

app.config.globalProperties.$t = (key) => {
    return window.t ? window.t(key) : key;
};

app.use(createPinia())
app.mount('#app')

// 先拿主进程探测到的内置内核版本，UA 版本选项据此生成（失败则保留兜底值）
Promise.resolve(window.electronAPI?.invoke('get-app-info'))
    .then((info) => setKernelMajorVersion(info?.kernelVersion?.major))
    .catch(() => { })
