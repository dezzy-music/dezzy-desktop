import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': resolve('src/shared') } },
    build: {
      // youtubei.js lee `package.json` › bugs.url en sus avisos, y electron-builder quita
      // `bugs` de los package.json de node_modules al empaquetar: en la app instalada el aviso
      // reventaba con «Cannot read properties of undefined (reading 'url')» y tumbaba la
      // búsqueda y la biblioteca. Empaquetada, el JSON queda incrustado completo.
      externalizeDeps: { exclude: ['youtubei.js'] },
    },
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
