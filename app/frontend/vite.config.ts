import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    include: ['react-pdf', '@react-pdf/renderer', 'tslib'],
  },
  build: {
    chunkSizeWarningLimit: 1800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) {
            return undefined
          }

          // Exact package matches only. A named chunk for the PDF report renderer would
          // also capture React itself and get preloaded on every page, so it is left to
          // the automatic splitting behind the lazy-loaded report modal.
          if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) {
            return 'react-vendor'
          }

          if (/node_modules[\\/](react-pdf|pdfjs-dist)[\\/]/.test(id)) {
            return 'pdf-viewer-vendor'
          }

          if (id.includes('lucide-react')) {
            return 'ui-vendor'
          }

          return undefined
        },
      },
    },
  },
})
