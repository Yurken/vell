import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // The prototype and desktop packaging output can contain unrelated HTML and symlinks.
  optimizeDeps: { entries: ['index.html'] },
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**', '**/runtime/**'] } },
  clearScreen: false,
  build: {
    target: ['es2022', 'safari16.4'],
    rollupOptions: {
      output: {
        manualChunks: {
          pdf: ['pdfjs-dist/legacy/build/pdf.mjs'],
          react: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
          icons: ['lucide-react'],
          desktop: ['@tauri-apps/api/core', '@tauri-apps/api/webview', '@tauri-apps/plugin-dialog'],
        },
      },
    },
  },
})
