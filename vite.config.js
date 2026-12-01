const path = require('node:path');
const { defineConfig } = require('vite');
const react = require('@vitejs/plugin-react');

function thaiEditDevBridgePlugin() {
  return {
    name: 'thai-edit-dev-bridge',
    configureServer(server) {
      const bridgePath = path.resolve(__dirname, 'dist-electron/electron/devBridge.js');
      // eslint-disable-next-line global-require, import/no-dynamic-require
      const { createDevApiMiddleware } = require(bridgePath);
      server.middlewares.use(createDevApiMiddleware(__dirname));
    },
  };
}

module.exports = defineConfig({
  base: './',
  plugins: [react(), thaiEditDevBridgePlugin()],
  server: {
    host: 'localhost',
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
