import {
  BrowserWindow,
  dialog,
  shell,
  screen,
  nativeImage,
  session,
} from 'electron';
import { rendererAppName } from './constants';
import { editorAddress, isEditorPage } from './editorPage';
import { setEditorPolicy } from './editorPolicy';
import { isEditorNavigation, outsideLink } from './editorLinks';
import { isWaitingForUpdate } from './instanceLock';
import { setOwnWindow } from './rendererOwner';
import { environment } from '../environments/environment';
import { addZoomKeys } from './zoomKeys';
import { join } from 'path';

export default class App {
  // Keep a global reference of the window object, if you don't, the window will
  // be closed automatically when the JavaScript object is garbage collected.
  static mainWindow: Electron.BrowserWindow;
  static pendingLesson?: string;
  static application: Electron.App;
  static BrowserWindow: typeof BrowserWindow;
  private static installAfterClose?: () => void;
  /** The window that shows a message about a link. */
  private static explainingWindow?: Electron.BrowserWindow;

  // Some installers start the new app before they ask this one to quit.
  // The editor must finish closing before the installer starts.
  static restartForUpdate(install: () => void) {
    if (!App.mainWindow) return install();
    if (App.installAfterClose) return;
    App.installAfterClose = install;
    App.mainWindow.close();
  }

  /** Tells the author that the update failed. An app that stays open also gets its editor back. */
  static updateFailed(staysOpen: boolean) {
    // A window that opens before the last one is gone also keeps the app running.
    if (staysOpen && !App.mainWindow) App.onReady();
    // The box waits for an answer, so the old window finishes closing first.
    setImmediate(() =>
      dialog.showErrorBox(
        'Could not install the update',
        staysOpen
          ? 'You can keep working in this version of RapidCMI5.'
          : 'RapidCMI5 is closing. Start it again to keep working.',
      ),
    );
  }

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
    const install = App.installAfterClose;
    App.installAfterClose = undefined;
    install?.();
  }

  private static openLink(address: string) {
    if (!address || address === 'about:blank') return;
    const window = App.mainWindow;
    const link = outsideLink(address);
    if (!link) {
      App.explainLink(window, 'This kind of link cannot be opened.');
      return;
    }
    shell
      .openExternal(link)
      .catch(() =>
        App.explainLink(window, 'Check your default browser or mail program.'),
      );
  }

  /**
   * Tells the author why a link did not open. A page in a slide can open several
   * links at once, so a window shows one message at a time. A window that has
   * closed in the meantime shows none.
   */
  private static async explainLink(
    window: Electron.BrowserWindow,
    detail: string,
  ) {
    if (window !== App.mainWindow || window === App.explainingWindow) return;
    App.explainingWindow = window;
    try {
      await dialog.showMessageBox(window, {
        type: 'error',
        message: 'Could not open the link',
        detail,
      });
    } catch (error) {
      console.error('Could not show why a link did not open:', error);
    } finally {
      // A new window can show its own message before this one is answered.
      if (App.explainingWindow === window) App.explainingWindow = undefined;
    }
  }

  /**
   * Answers what a page asks of the computer. The editor and the pages in its
   * slides start only the programs for links that the editor opens itself, and
   * the mail program for an empty message. A sign-in has a window of its own and
   * can start any program it needs.
   */
  private static answerRequests({ defaultSession }: typeof session) {
    defaultSession.setPermissionRequestHandler(
      (page, permission, answer, details) => {
        const address = 'externalURL' in details && details.externalURL;
        answer(
          permission !== 'openExternal' ||
            page !== App.mainWindow?.webContents ||
            (!!address &&
              (/^mailto:\??$/.test(address) || !!outsideLink(address))),
        );
      },
    );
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
  private static onSecondInstance(
    _event: Electron.Event,
    _argv: string[],
    _cwd: string,
    data: unknown,
  ) {
    // An updated app that waits for this one to end does not ask to see it.
    if (isWaitingForUpdate(data)) return;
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
    setOwnWindow(App.mainWindow.webContents, (address) =>
      isEditorPage(address, App.application.isPackaged),
    );
    App.mainWindow.setMenu(null);
    addZoomKeys(App.mainWindow.webContents);
    App.mainWindow.webContents.on('did-navigate', () => {
      App.pendingLesson = undefined;
    });
    let asking = false;
    App.mainWindow.webContents.on('will-prevent-unload', (event) => {
      if (asking) return;
      asking = true;
      try {
        const choice = dialog.showMessageBoxSync(App.mainWindow, {
          type: 'warning',
          buttons: ['Stay', 'Close without saving'],
          defaultId: 0,
          cancelId: 0,
          message: App.pendingLesson
            ? `Closing will lose the suggested lesson “${App.pendingLesson}” and any unsaved changes.`
            : 'You have changes that are not saved.',
        });
        // Preventing this event overrides the editor's request to stay.
        if (choice === 1) event.preventDefault();
        else App.installAfterClose = undefined;
      } finally {
        asking = false;
      }
    });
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

    const { webContents } = App.mainWindow;
    const staysInEditor = (url: string) =>
      isEditorNavigation(url, webContents.getURL(), App.application.isPackaged);
    webContents.on('will-navigate', (event) => {
      if (staysInEditor(event.url)) return;
      event.preventDefault();
      App.openLink(event.url);
    });
    webContents.on('will-redirect', (event) => {
      if (event.isMainFrame && !staysInEditor(event.url))
        event.preventDefault();
    });
    webContents.setWindowOpenHandler(({ url, postBody }) => {
      if (!postBody && !staysInEditor(url)) App.openLink(url);
      return { action: 'deny' };
    });

    // Emitted when the window is closed.
    App.mainWindow.on('closed', () => {
      // Dereference the window object, usually you would store windows
      // in an array if your app supports multi windows, this is the time
      // when you should delete the corresponding element.
      this.onClose();
    });
  }

  private static loadMainWindow() {
    App.mainWindow.loadURL(editorAddress(App.application.isPackaged));
  }

  static main(app: Electron.App, browserWindow: typeof BrowserWindow) {
    // we pass the Electron.App object and the
    // Electron.BrowserWindow into this function
    // so this class has no dependencies. This
    // makes the code easier to write tests for

    App.BrowserWindow = browserWindow;
    App.application = app;

    // Only a window should select a client certificate for the user.
    app.on('select-client-certificate', (event, page, _url, _list, select) => {
      if (page !== null) return;
      event.preventDefault();
      select();
    });

    App.application.on('window-all-closed', App.onWindowAllClosed); // Quit when all windows are closed.
    // Every window shares this session, so one policy lasts for all of them.
    const openEditor = () => {
      setEditorPolicy(session.defaultSession.webRequest, app.isPackaged);
      App.answerRequests(session);
      App.onReady();
    };
    if (app.isReady()) openEditor();
    else app.once('ready', openEditor);
    App.application.on('activate', App.onActivate); // App is activated
    App.application.on('second-instance', App.onSecondInstance); // App is started again
  }
}
