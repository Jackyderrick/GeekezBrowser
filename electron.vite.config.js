import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.js'),
          language: resolve(__dirname, 'src/main/language.js'),
          'sync-format': resolve(__dirname, 'src/main/sync-format.js'),
          'sync-revisions': resolve(__dirname, 'src/main/sync-revisions.js'),
          'webdav-store': resolve(__dirname, 'src/main/webdav-store.js'),
          'r2-store': resolve(__dirname, 'src/main/r2-store.js'),
          'webdav-sync': resolve(__dirname, 'src/main/webdav-sync.js'),
          'profile-sync': resolve(__dirname, 'src/main/profile-sync.js'),
          'profile-cookies': resolve(__dirname, 'src/main/profile-cookies.js'),
          'passkeys': resolve(__dirname, 'src/main/passkeys.js'),
          'local-api-security': resolve(__dirname, 'src/main/local-api-security.js'),
          'chromium-path': resolve(__dirname, 'src/main/chromium-path.js'),
          'kernel-version': resolve(__dirname, 'src/main/kernel-version.js'),
          'kernel-manager': resolve(__dirname, 'src/main/kernel-manager.js'),
          'close-behavior': resolve(__dirname, 'src/main/close-behavior.js'),
          'native-glass': resolve(__dirname, 'src/main/native-glass.js'),
          'xray-assets': resolve(__dirname, 'src/main/xray-assets.js'),
          'local-proxy-port': resolve(__dirname, 'src/main/local-proxy-port.js'),
          'audio-noise': resolve(__dirname, 'src/main/audio-noise.js'),
          'canvas-noise': resolve(__dirname, 'src/main/canvas-noise.js'),
          'webgl-noise': resolve(__dirname, 'src/main/webgl-noise.js'),
          'media-device-profile': resolve(__dirname, 'src/main/media-device-profile.js'),
          'voice-profile': resolve(__dirname, 'src/main/voice-profile.js'),
          'worker-fingerprint': resolve(__dirname, 'src/main/worker-fingerprint.js'),
          'fingerprint-baselines': resolve(__dirname, 'src/main/fingerprint-baselines.js'),
          'ip-consistency': resolve(__dirname, 'src/main/ip-consistency.js'),
          'proxy-ip-refresh': resolve(__dirname, 'src/main/proxy-ip-refresh.js'),
          'cloud-auth': resolve(__dirname, 'src/main/cloud-auth.js'),
          'proxy-shop': resolve(__dirname, 'src/main/proxy-shop.js'),
          'profile-recycle-bin': resolve(__dirname, 'src/main/profile-recycle-bin.js'),
          'account-vault': resolve(__dirname, 'src/main/account-vault.js'),
          'window-manager': resolve(__dirname, 'src/main/window-manager.js')
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.js')
        }
      }
    }
  },
  renderer: {
    // 部分 Windows 环境 localhost 优先解析到 IPv6，而 Electron 走 IPv4 会 ERR_CONNECTION_REFUSED
    server: {
      host: '127.0.0.1'
    },
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: [vue()]
  }
})
