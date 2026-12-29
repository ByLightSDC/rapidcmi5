import { app, dialog } from 'electron';

// Loading main also opens the settings stores, so wait for consent before importing it.
if (
  process.platform === 'linux' &&
  app.isPackaged &&
  app.commandLine.hasSwitch('no-sandbox')
) {
  app.once('ready', () => {
    const choice = dialog.showMessageBoxSync({
      type: 'warning',
      title: 'RapidCMI5',
      message: 'RapidCMI5 cannot keep course pages apart from your computer',
      detail:
        'This system does not allow it yet. A course from someone you do not know could then reach your files. The README explains how to allow it on Ubuntu. Open anyway only if you trust the courses you work on.',
      buttons: ['Quit', 'Open anyway'],
      defaultId: 0,
      cancelId: 0,
    });
    if (choice === 1) require('./main');
    else app.quit();
  });
} else {
  require('./main');
}
