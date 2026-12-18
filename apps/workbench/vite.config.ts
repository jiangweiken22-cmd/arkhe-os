import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  define: {
    'process.env.IS_PREACT': JSON.stringify('false'),
  },
  server: {
    port: 5178,
    host: '127.0.0.1',
    // 开发时把 /api（含 /events 的 SSE）和 /ws（多人实时协同通道）转发到本地服务；正式由服务端自己托管 dist
    proxy: {
      '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false },
      '/ws': { target: 'http://127.0.0.1:8787', ws: true, changeOrigin: false },
    },
  },
});
