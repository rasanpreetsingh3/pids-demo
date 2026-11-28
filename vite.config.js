import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import camProxy from './vite-camproxy.js';

export default defineConfig({
  plugins: [react(), camProxy()],
  // onnxruntime-web loads its own .wasm/.mjs relative to the package; pre-bundling breaks that.
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  server: { port: 5173, open: false },
});
