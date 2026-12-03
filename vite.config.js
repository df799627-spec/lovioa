import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['src/huixing/**/*.test.ts'],
    setupFiles: ['./src/huixing/test/setup.ts'],
  },
  server: {
    watch: {
      ignored: ['**/output/**', '**/.playwright-cli/**'],
      // /mnt/d 是 WSL 挂载的 Windows 盘，inotify 不生效，必须用轮询
      usePolling: true,
      interval: 500,
    },
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
})
