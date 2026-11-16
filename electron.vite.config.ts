import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': resolve('src/shared') } },
  },
  preload: {
    resolve: { alias: { '@shared': resolve('src/shared') } },
    build: {
      // Los preloads con sandbox no pueden hacer require de node_modules: se empaquetan.
      externalizeDeps: { exclude: ['bgutils-js'] },
      rollupOptions: {
        input: {
          index: resolve('src/preload/index.ts'),
          potoken: resolve('src/preload/potoken.ts'),
        },
      },
    },
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared'),
      },
    },
    plugins: [react()],
  },
})
