import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import videos from './vite-plugin-videos.js'

const repository = process.env.GITHUB_REPOSITORY?.split('/')[1]
const base = process.env.GITHUB_PAGES === 'true' && repository && !repository.endsWith('.github.io')
    ? `/${repository}/`
    : '/'

// в dev-режиме /admin и /admin/ открывают исходник панели (admin/index.html) —
// в сборке это делает второй вход rollupOptions.input
function adminDev() {
  return {
    name: 'admin-dev-rewrite',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === '/admin' || req.url === '/admin/') req.url = '/admin/index.html'
        next()
      })
    },
  }
}

export default defineConfig({
  base,
  plugins: [react(), videos(), adminDev()],
  server: { proxy: { '/api': process.env.BACKEND_URL || 'http://localhost:3000' } },
  build: {
    rollupOptions: {
      // два входа: сайт (index.html) и админ-панель (admin/index.html → dist/admin/)
      input: { main: resolve(__dirname, 'index.html'), admin: resolve(__dirname, 'admin/index.html') },
    },
  },
})
