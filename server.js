'use strict';

/**
 * FORM Studio (FORM TTM) — Production Web Server Entry Point (Plesk / Node.js)
 *
 * Plesk Node.js Settings:
 *   - Application Startup File: server.js
 *   - Build command before start: npm run build:web
 *   - Environment Variables: GEMINI_API_KEY, ELECTRON_SKIP_BINARY_DOWNLOAD=1
 */
const fs = require('node:fs');
const path = require('node:path');

const serverEntry = path.join(__dirname, 'dist-electron', 'electron', 'webServer.js');
if (!fs.existsSync(serverEntry)) {
  console.error(
    '[FORM Studio] Missing compiled server at dist-electron/electron/webServer.js.\n' +
      'Please run "npm run build:web" before starting server.js.'
  );
  process.exit(1);
}

const { startWebServer } = require(serverEntry);
startWebServer({ projectRoot: __dirname });
