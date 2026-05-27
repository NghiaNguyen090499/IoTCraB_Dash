import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// @nhom      : cuaLot-system / Dashboard
// @chucnang  : Vite config — proxy API và WebSocket MQTT
// @lienquan  : dashboard/package.json
// @alias     : vite, config, build, dev-server

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    // Cho phép mọi hostname (nginx proxy qua upstream 'dashboard_app')
    allowedHosts: true,
    proxy: {
      '/api/v1/auth': {
        target: 'http://auth-service:8001',
        changeOrigin: true,
      },
      '/api/v1/sensors': {
        target: 'http://sensor-service:8002',
        changeOrigin: true,
      },
      '/api/v1/vision': {
        target: 'http://vision-service:8003',
        changeOrigin: true,
      },
      '/api/v1/control': {
        target: 'http://device-control-service:8004',
        changeOrigin: true,
      },
    },
  },
  define: {
    // Expose env vars có prefix VITE_ vào client
    __APP_VERSION__: JSON.stringify('1.0.0'),
  },
})
