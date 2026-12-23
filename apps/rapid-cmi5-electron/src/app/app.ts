import { BrowserWindow, shell, screen, nativeImage } from 'electron';
import { rendererAppName, rendererAppPort } from './constants';
import { setOwnWindow } from './rendererOwner';
import { environment } from '../environments/environment';
import { join } from 'path';
import { fileURLToPath, format } from 'url';

export default class App {
  // Keep a global reference of the window object, if you don't, the window will
  // be closed automatically when the JavaScript object is garbage collected.
  static mainWindow: Electron.BrowserWindow;
  static application: Electron.App;
  static BrowserWindow: typeof BrowserWindow;

  public static isDevelopmentMode() {
    const isEnvironmentSet: boolean = 'ELECTRON_IS_DEV' in process.env;
    const getFromEnvironment: boolean =
      parseInt(process.env.ELECTRON_IS_DEV || '10', 10) === 1;

    return isEnvironmentSet ? getFromEnvironment : !environment.production;
  }

  public static isTestMode() {
    const isEnvironmentSet: boolean = 'ELECTRON_IS_TEST' in process.env;
    const getFromEnvironment: boolean = process.env.ELECTRON_IS_TEST === 'true';

    // Only use test mode if explicitly set to 'true'
    return isEnvironmentSet && getFromEnvironment;
  }

  private static onWindowAllClosed() {
    if (process.platform !== 'darwin') {
      App.application.quit();
    }
  }

  private static onClose() {
    // Dereference the window object, usually you would store windows
    // in an array if your app supports multi windows, this is the time
    // when you should delete the corresponding element.
    // @ts-expect-error The field type does not include null.
    App.mainWindow = null;
  }

  private static onRedirect(event: any, url: string) {
    if (url !== App.mainWindow.webContents.getURL()) {
      // this is a normal external redirect, open it in a new browser window
      event.preventDefault();
      shell.openExternal(url);
    }
  }

  private static onReady() {
    // This method will be called when Electron has finished
    // initialization and is ready to create browser windows.
    // Some APIs can only be used after this event occurs.

    //This sets dock icon and label to match packaged apps
    App.application.setName('RapidCMI5');
    if (process.platform === 'darwin') {
      const icon = nativeImage.createFromPath(
        join(__dirname, 'assets', 'icon.png'),
      );
      App.application.dock?.setIcon(icon);
    }
    if (rendererAppName) {
      App.initMainWindow();
      App.loadMainWindow();
    }
  }

  private static onActivate() {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (App.mainWindow === null) {
      App.onReady();
    }
  }

  /** Brings the open app forward when an author starts it again. */
  private static onSecondInstance() {
    // On macOS the app stays open without a window.
    if (!App.mainWindow) {
      App.onReady();
      return;
    }
    if (App.mainWindow.isMinimized()) App.mainWindow.restore();
    App.mainWindow.show();
    App.mainWindow.focus();
  }

  private static initMainWindow() {
    const workAreaSize = screen.getPrimaryDisplay().workAreaSize;
    const width = Math.min(1280, workAreaSize.width || 1280);
    const height = Math.min(720, workAreaSize.height || 720);
    // Create the browser window.
    App.mainWindow = new BrowserWindow({
      icon: join(
        __dirname,
        'assets',
        process.platform === 'win32' ? 'icon.ico' : 'icon.png',
      ),
      width: width,
      height: height,
      show: false,
      webPreferences: {
        contextIsolation: true,
        backgroundThrottling: false,
        preload: join(__dirname, 'main.preload.js'),
      },
    });
    setOwnWindow(App.mainWindow.webContents, App.isAppPage);
    App.mainWindow.setMenu(null);
    App.mainWindow.center();

    // if main window is ready to show, close the splash window and show the main window
    App.mainWindow.once('ready-to-show', () => {
      App.mainWindow.show();
    });
    // if (this.isDevelopmentMode()) {
    // App.mainWindow.webContents.openDevTools({ mode: 'detach' });
    // }
    // You can expose dev tools with this
    // App.mainWindow.webContents.openDevTools({ mode: 'detach' });

    // handle all external redirects in a new browser window
    // App.mainWindow.webContents.on('will-navigate', App.onRedirect);
    // App.mainWindow.webContents.on('new-window', (event, url, frameName, disposition, options) => {
    //     App.onRedirect(event, url);
    // });

    // Emitted when the window is closed.
    App.mainWindow.on('closed', () => {
      // Dereference the window object, usually you would store windows
      // in an array if your app supports multi windows, this is the time
      // when you should delete the corresponding element.
      this.onClose();
    });
  }

  /** The page of the packaged app. */
  private static get indexFile() {
    return join(__dirname, '..', rendererAppName, 'index.html');
  }

  /** Whether an address is the app's own page, which an unpackaged app loads from a server on this computer. */
  private static isAppPage(address: string) {
    const url = URL.canParse(address) ? new URL(address) : null;
    if (App.application.isPackaged)
      return url?.protocol === 'file:' && fileURLToPath(url) === App.indexFile;
    return (
      url?.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    );
  }

  private static loadMainWindow() {
    // load the index.html of the app.
    if (!App.application.isPackaged) {
      App.mainWindow.loadURL(`http://localhost:${rendererAppPort}`);
    } else {
      App.mainWindow.loadURL(
        format({
          pathname: App.indexFile,
          protocol: 'file:',
          slashes: true,
        }),
      );
    }
  }

  static main(app: Electron.App, browserWindow: typeof BrowserWindow) {
    // we pass the Electron.App object and the
    // Electron.BrowserWindow into this function
    // so this class has no dependencies. This
    // makes the code easier to write tests for

    App.BrowserWindow = browserWindow;
    App.application = app;

    App.application.on('window-all-closed', App.onWindowAllClosed); // Quit when all windows are closed.
    App.application.on('ready', App.onReady); // App is ready to load data
    App.application.on('activate', App.onActivate); // App is activated
    App.application.on('second-instance', App.onSecondInstance); // App is started again
  }
}
