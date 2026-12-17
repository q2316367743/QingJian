import { fileURLToPath, URL } from 'node:url'
import { dashouMock } from '@dashou/cli/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [vue(), dashouMock()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5227,
    strictPort: true,
    watch: { ignored: ['**/src-dashou/dashou-dist/**', '**/src-dashou/ui/**', '**/.dashou-mock/**'] }
  },
  build: { target: 'es2022', minify: 'esbuild', sourcemap: false }
})
