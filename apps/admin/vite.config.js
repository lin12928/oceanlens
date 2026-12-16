import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

function resolveManualChunk(id) {
  const normalized = id.replace(/\\/g, '/')
  if (!normalized.includes('/node_modules/')) return undefined
  if (normalized.includes('/node_modules/@element-plus/icons-vue/')) return 'el-icons'
  if (normalized.includes('/node_modules/element-plus/es/components/table/')) return 'el-table'
  if (
    /\/node_modules\/element-plus\/es\/components\/(date-picker|date-picker-panel|time-picker)\//.test(normalized) ||
    normalized.includes('/node_modules/dayjs/')
  ) {
    return 'el-picker'
  }
  if (normalized.includes('/node_modules/element-plus/')) return 'el-core'
  if (/\/node_modules\/(vue|@vue|vue-router|pinia)\//.test(normalized)) return 'vue-vendor'
  if (normalized.includes('/node_modules/axios/')) return 'vendor-axios'
  return undefined
}

export default defineConfig({
  base: process.env.VITE_ADMIN_BASE || '/admin/',
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://127.0.0.1:3000', changeOrigin: true },
      '/uploads': { target: 'http://127.0.0.1:3000', changeOrigin: true },
      '/media': { target: 'http://127.0.0.1:3000', changeOrigin: true }
    }
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: resolveManualChunk
      }
    }
  }
})
