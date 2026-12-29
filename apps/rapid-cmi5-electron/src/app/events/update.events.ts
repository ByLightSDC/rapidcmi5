import { app, dialog, MessageBoxOptions, shell } from 'electron';
import { autoUpdater, DebUpdater, type UpdateInfo } from 'electron-updater';
import App from '../app';

const isDeb = autoUpdater instanceof DebUpdater;
const releases = 'https://github.com/ByLightSDC/rapidcmi5/releases/latest';

/** Set from the moment the author's Restart reaches the installer. */
let isInstalling = false;

/** Set while the installer starts. A failure in that time stops the restart. */
let isStarting = false;

export default class UpdateEvents {
  static initAutoUpdateService() {
    if (App.isDevelopmentMode()) {
      console.log('Auto update skipped in development mode.');
      return;
    }

    autoUpdater.autoDownload = !isDeb;
    autoUpdater.autoInstallOnAppQuit = !isDeb;
    autoUpdater.allowPrerelease = false;

    const checkForUpdates = () => {
      console.log('Initializing GitHub release auto update service...');
      UpdateEvents.checkForUpdates();
    };

    if (app.isReady()) {
      checkForUpdates();
    } else {
      app
        .whenReady()
        .then(checkForUpdates)
        .catch((error) => {
          console.error('Failed to initialize auto update service:', error);
        });
    }
  }

  static checkForUpdates() {
    if (App.isDevelopmentMode()) {
      return;
    }

    autoUpdater.checkForUpdates().catch((error) => {
      console.error('Failed to check for updates:', error);
    });
  }
}

autoUpdater.on('checking-for-update', () => {
  console.log('Checking for updates...');
});

autoUpdater.on('update-available', (info: UpdateInfo) => {
  console.log(`Update available: ${info.version}`);
});

// Installing a deb can ask for a password even on an ordinary quit.
if (isDeb) {
  autoUpdater.once('update-available', (info: UpdateInfo) => {
    dialog
      .showMessageBox({
        type: 'info',
        title: 'Application Update',
        message: `RapidCMI5 ${info.version} is available.`,
        detail:
          'Download the new installer from the releases page, close RapidCMI5, then install it over this version. Your projects stay as they are.',
        buttons: ['Open releases page', 'Later'],
        cancelId: 1,
      })
      .then(({ response }) => {
        if (response === 0) return shell.openExternal(releases);
      })
      .catch(() => {
        dialog.showErrorBox(
          'Application Update',
          `To download the update, open ${releases}`,
        );
      });
  });
}

autoUpdater.on('update-not-available', (info: UpdateInfo) => {
  console.log(`Application is up to date: ${info.version}`);
});

autoUpdater.on('download-progress', (progress) => {
  console.log(
    `Update download progress: ${progress.percent.toFixed(1)}% ` +
      `(${progress.transferred}/${progress.total})`,
  );
});

autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
  const dialogOpts: MessageBoxOptions = {
    type: 'info',
    buttons: ['Restart', 'Later'],
    title: 'Application Update',
    message: `RapidCMI5 ${info.version} has been downloaded.`,
    detail: 'Restart the application to apply the update.',
  };

  dialog.showMessageBox(dialogOpts).then((returnValue) => {
    if (returnValue.response === 0) {
      App.restartForUpdate(() => {
        isInstalling = true;
        isStarting = true;
        autoUpdater.quitAndInstall();
        isStarting = false;
      });
    }
  });
});

autoUpdater.on('error', (error) => {
  console.error('There was a problem updating the application:', error);
  if (!isInstalling) return;
  isInstalling = false;
  // Once the installer has started, only macOS keeps an app without a window open.
  App.updateFailed(isStarting || process.platform === 'darwin');
});
