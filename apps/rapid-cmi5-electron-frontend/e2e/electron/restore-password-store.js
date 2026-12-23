// Playwright loads its own script into every Electron app it launches, and
// that script adds the Chromium switch that keeps passwords in plain text.
// This script is loaded after it and removes that switch again, so safe
// storage chooses its backend from the desktop, as the shipped app does.
const { app } = require('electron');

app.commandLine.removeSwitch('password-store');
