import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
      '/uploads': 'http://localhost:3000',
      '/visionlab-api': {
        target:
          process.env.VISIONLAB_API_URL ||
          process.env.VAS_OOH_URL ||
          `http://127.0.0.1:${process.env.VISIONLAB_PORT || 8001}`,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/visionlab-api/, '/api'),
      },
    },
  },
})
