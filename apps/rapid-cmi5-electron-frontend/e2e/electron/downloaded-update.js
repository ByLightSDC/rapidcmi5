// The built app bundles its own updater. Find that instance as the app
// subscribes, then let its normal update and quit handlers run.
const { app, dialog } = require('electron');
const { EventEmitter } = require('node:events');
const { appendFileSync, unlinkSync } = require('node:fs');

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
    app.on('download-for-test', (failure) => download(this, failure));
  }
  return on.call(this, name, listener);
};

function download(updater, failure) {
  updater.downloadedUpdateHelper = { file: 'update', downloadedFileInfo: {} };
  updater.doInstall = ({ isSilent, isForceRunAfter }) => {
    record({ isSilent, isForceRunAfter });
    // An installer starts by removing the old app, which this path cannot do.
    if (failure === 'early') unlinkSync(`${process.env.EXIT_LOG}/app`);
    // The Windows installer reports a file that cannot run after it returned.
    if (failure === 'late')
      updater
        .spawnLog(`${process.env.EXIT_LOG}/installer`)
        .catch((error) => updater.dispatchError(error));
    return true;
  };
  dialog.showErrorBox = (error, advice) => record({ error, advice });
  dialog.showMessageBox = async () => ({ response: 0 });
  updater.emit('update-downloaded', { version: '2.0.0' });
  updater.addQuitHandler();
}
