// The built app bundles its own updater. Find that instance as the app
// subscribes, then let its normal update and quit handlers run.
const { app, dialog } = require('electron');
const { EventEmitter } = require('node:events');
const { appendFileSync } = require('node:fs');

const record = (value) =>
  appendFileSync(process.env.EXIT_LOG, JSON.stringify(value) + '\n');

app.on('answer-for-test', (answer) => {
  dialog.showMessageBoxSync = (_window, { buttons, defaultId, cancelId }) => {
    record({ buttons, defaultId, cancelId });
    return answer;
  };
});

const on = EventEmitter.prototype.on;
EventEmitter.prototype.on = function (name, listener) {
  if (
    name === 'update-downloaded' &&
    typeof this.addQuitHandler === 'function'
  ) {
    EventEmitter.prototype.on = on;
    app.on('download-for-test', () => download(this));
  }
  return on.call(this, name, listener);
};

function download(updater) {
  updater.downloadedUpdateHelper = { file: 'update', downloadedFileInfo: {} };
  updater.doInstall = ({ isSilent, isForceRunAfter }) => {
    record({ isSilent, isForceRunAfter });
    return true;
  };
  dialog.showMessageBox = async () => ({ response: 0 });
  updater.emit('update-downloaded', { version: '2.0.0' });
  updater.addQuitHandler();
}
