const path = require('path');
const base = require('./webpack.renderer.config.js');

/**
 * Headless renderer bundle.
 *
 * Identical webpack setup to the Electron renderer (same polyfills, loaders,
 * and HTML template) but with a different entry — headless-entry.ts installs
 * the Playwright bridge shim before booting the shared renderer — and a
 * separate output directory the headless host serves.
 *
 * @type {import('webpack').Configuration}
 */
module.exports = {
  ...base,
  entry: './src/renderer/headless-entry.ts',
  output: {
    ...base.output,
    path: path.resolve(__dirname, 'dist/headless-renderer'),
  },
};
