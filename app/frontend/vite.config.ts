import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { contentSecurityPolicy } from './csp.ts'

/** Build only: the dev server needs inline scripts and a websocket for hot reload. */
function contentSecurityPolicyPlugin(apiBaseUrl: string): Plugin {
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: {
          'http-equiv': 'Content-Security-Policy',
          content: contentSecurityPolicy(apiBaseUrl),
        },
        injectTo: 'head-prepend',
      },
    ],
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    contentSecurityPolicyPlugin(loadEnv(mode, import.meta.dirname).VITE_API_BASE_URL ?? ''),
  ],
  optimizeDeps: {
    include: ['react-pdf', '@react-pdf/renderer'],
  },
  build: {
    chunkSizeWarningLimit: 1800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Exact package matches only. A named chunk for one of the PDF libraries would also
          // capture modules that the entry needs and get preloaded on every page, so they are
          // left to the automatic splitting behind their lazy imports.
          if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) {
            return 'react-vendor'
          }

          if (id.includes('lucide-react')) {
            return 'ui-vendor'
          }

          return undefined
        },
      },
    },
  },
}))
