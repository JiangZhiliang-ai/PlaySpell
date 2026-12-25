const { app } = require('electron');
const { resolve } = require('node:path');
const { mkdirSync } = require('node:fs');
const profile = resolve('.playspell-eval/offline/profile');
mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
app.setPath('sessionData', profile);
app.on('window-all-closed', () => {});
const keepAlive = setInterval(() => {}, 1000);
app.whenReady().then(() => import('./eval-offline.mjs')).catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  clearInterval(keepAlive);
  app.exit(process.exitCode || 0);
});
