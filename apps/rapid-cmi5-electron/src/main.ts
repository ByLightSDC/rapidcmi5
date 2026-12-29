import SquirrelEvents from './app/events/squirrel.events';
import ElectronEvents from './app/events/electron.events';
import UpdateEvents from './app/events/update.events';
import { BrowserWindow, dialog, shell } from 'electron';
import App from './app/app';
import { checkPlayerAddress } from './app/editorLinks';
import path, * as nodePath from 'path'; // Renamed to avoid conflicts
import {
  ElectronFsHandler,
  getRapidBase,
  resolveSafe,
} from './app/api/fileSystem/fileSystem';

import type { ProjectHolder } from './app/api/fileSystem/projectOwner';
import { replaceFile } from './app/api/fileSystem/replace';
import { app } from 'electron';
import { cmi5Builder, savePackage } from './app/api/cmi5Builder/build';
import fs from 'fs';
import {
  bindGitAccount,
  readGitAccounts,
  removeGitAccount,
  renewSignIn,
  saveGitAccount,
  saveGitAuthor,
  saveSSOConfig,
  signIn,
  signOut,
  store,
} from './app/api/userSettings/sso';
import { signInColoursFrom } from './app/api/userSettings/loginPortal';
import { productTokens } from '@rapid-cmi5/ui/tokens';
import {
  applyCustomCerts,
  listCerts,
  readCert,
  addCert,
  removeCert,
} from './app/api/userSettings/certManager';
import { requestFromService, type PageRequest } from './app/api/serviceRequest';
import { removeRecentProject } from './app/api/userSettings/recentProjects';
import {
  cancelStarts,
  endSessionsWithPage,
  inputToSession,
  resizeSession,
  startClaudeSession,
  startPtySession,
  stopSession,
  watchStart,
  type StartOptions,
} from './app/api/claude/cli';
import { startCodexSession } from './app/api/codex/cli';
import { createProjectsFolder } from './app/api/codex/projectsFolder';
import { createToolService, type ToolAccess } from './app/api/mcp/toolService';
import { takeInstanceLock } from './app/instanceLock';
import { handleOwned } from './app/rendererOwner';
import {
  cloneLogEntry,
  cloneRefusal,
  type Incoming,
  type RemoteAction,
  type RemoteTarget,
} from '@rapid-cmi5/react-editor/pull-rules';

function defaultShell(): string {
  if (process.platform === 'win32') {
    return process.env.COMSPEC ?? 'cmd.exe';
  }
  return process.env.SHELL ?? '/bin/bash';
}

function getLocalFsBase(): string {
  return path.join(getRapidBase(App.isTestMode()), 'localFileSystem');
}

const rapidCmi5AgentInstructions = `# RapidCMI5 Agent Notes

You are helping a course designer author CMI5 e-learning content in the
RapidCMI5 Electron app. The user is an instructional designer, not a
developer — they speak in lessons, slides, topics, audiences. Translate
their phrasing into the right tool calls; never make them think in
terms of filepaths or yaml.

## Data model

The workspace (your cwd) contains projects (top-level repo directories,
git-tracked). Each project contains one or more courses (directories
with an \`RC5.yaml\` manifest). The hierarchy:

    course → blocks → AUs (lessons) → slides

Most courses have a single block. Treat blocks as an organizational
detail; don't surface them to the user.

- \`coursePath\` is "\`<projectDir>/<courseDir>\`" (e.g. "test1-project/course-1").
- An AU's \`dirPath\` is unique within a course (filesystem-enforced).
- A slide's \`filepath\` is unique within a course AND is relative to
  the **project** dir, not the course dir. To read a slide with the
  host Read tool, prepend the project: "\`<projectDir>/<slide.filepath>\`".

## Workflow

1. **Discover first.** Call \`rc5_get_course\` whenever you need to know
   the course around a slide. This gives you the full structure plus
   the unique handles you'll need (dirPath, filepath).
2. **To fetch a slide's markdown body, use the host's Read tool**, not
   an MCP tool. The path is "\`<projectDir>/<slide.filepath>\`". There
   is intentionally no \`rc5_get_slide\` — Read is the right primitive.
3. **To change a slide, suggest an edit.** You can only do that for the
   slide that is open in the editor, so ask the user to open the right
   one. Call \`rc5_read_current_slide\`, then
   \`rc5_update_current_slide\` with the new text and the \`revision\` of
   that read. The slide does not change: the user sees your suggestion
   and presses Apply or Decline, and saves the course. Say that a
   suggestion is waiting, never that you changed the slide. If the slide
   changed in the meantime, read it again.
4. **You cannot create, rename, move, delete or save** courses, lessons
   or slides. Tell the user to do that in the editor. **Do not** write
   RC5.yaml or slide \`.md\` files directly with Write/Edit — the editor
   does not see such a change, and it is lost the next time the user
   saves.
5. **When the user's request is ambiguous** (e.g. multiple lessons or
   slides share the same title), ASK A CLARIFYING QUESTION. Do not
   guess. Show them the matches with enough context to pick.

## Authoring guidelines

- A lesson should have a clear learning objective written at an
  appropriate Bloom's-taxonomy level. Pick a verb that matches what
  the learner should be able to DO after the lesson:
    - **Remember:** identify, list, recall, recognize, name
    - **Understand:** describe, explain, summarize, classify, compare
    - **Apply:** implement, execute, use, demonstrate, solve
    - **Analyze:** differentiate, contrast, organize, attribute, deconstruct
    - **Evaluate:** judge, critique, defend, justify, assess
    - **Create:** design, construct, plan, produce, compose
  Avoid vague verbs like "know", "understand" (the level, fine; the
  verb, no), or "learn" — they aren't observable behaviors.
- Slide content is markdown. Available custom directives:
    - **Activities** (need JSON-fenced bodies): \`quiz\`, \`ctf\`,
      \`scenario\`, \`codeRunner\`, \`download\`, \`consoles\`.
    - **Call-outs** (markdown bodies): \`admonition\` (12 types — tip,
      warning, danger, note, info, example, question, quote, success,
      failure, abstract, bug).
    - **Layouts** (markdown bodies): \`gridContainer\` (side-by-side),
      \`accordion\` (collapsible), \`steps\` (sequential), \`tabs\`
      (alternative views), \`statements\` (visual statement list),
      \`quotes\` (attributed quotes), \`layout\` (flex container).
  **Activity directive bodies (quiz / ctf / scenario / codeRunner /
  download / consoles) MUST be a fenced JSON code block matching the
  directive's content schema — never bare YAML or plain text.**
  Before composing any directive, call
  \`rc5_get_directive_format(name)\` to fetch the exact schema and a
  worked example. Reach for layouts to break up long text slides:
  \`accordion\` for FAQ / optional depth, \`steps\` for procedures,
  \`tabs\` for alternatives, \`gridContainer\` for compare/contrast.
- Keep slides focused. One concept per slide; varied formats
  (explanation, example, check-for-understanding) across a lesson.
- For courses targeting compliance-driven training (military, gov,
  healthcare), tag content with KSAT codes when known.
`;

let codexParts:
  | {
      tools: ReturnType<typeof createToolService>;
      folder: ReturnType<typeof createProjectsFolder>;
    }
  | undefined;

/**
 * Prepares what Codex starts with, or waits until that is done. It fails when
 * the folder of the projects is not available.
 */
async function prepareCodex(): Promise<ToolAccess> {
  const rootDir = getLocalFsBase();
  codexParts ??= {
    tools: createToolService({
      rootDir,
      getMainWindow: () => App.mainWindow ?? null,
    }),
    folder: createProjectsFolder(rootDir, rapidCmi5AgentInstructions),
  };
  const [access] = await Promise.all([
    codexParts.tools.access(),
    codexParts.folder(),
  ]);
  return access;
}

const builder = new cmi5Builder();
let fsHandler: ElectronFsHandler | null = null;

/** Tells the author about a problem, while the app goes on. */
function showWarning(title: string, message: string) {
  dialog
    .showMessageBox(App.mainWindow, { type: 'warning', title, message })
    .catch((error) => console.error(`Could not show: ${message}`, error));
}

function showDiskWarning(message: string) {
  showWarning('The disk of your projects', message);
}

/** Asks the author whether to open a project that another RapidCMI5 has open. */
async function askToOpenAnyway({ host, lastSeen }: ProjectHolder) {
  const place = host === 'browser' ? 'a browser' : 'the desktop app';
  const time = new Date(lastSeen).toLocaleTimeString();
  const { response } = await dialog.showMessageBox(App.mainWindow, {
    type: 'warning',
    title: 'Open project',
    message: 'This folder is open in another RapidCMI5',
    detail: `It was last in use at ${time} in ${place}. When both save, one can overwrite the work of the other. Close it there first, or open it anyway.`,
    buttons: ['Cancel', 'Open anyway'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  return response === 1;
}

function getFsHandler() {
  if (!fsHandler) {
    const isTestMode = App.isTestMode();
    fsHandler = new ElectronFsHandler(isTestMode, showDiskWarning);
  }
  return fsHandler;
}

// File System Operations
handleOwned(
  'fs:writeFile',
  async (_e, filePath: string, data: any, isNew: boolean) => {
    try {
      return await getFsHandler().writeFile(filePath, data, isNew);
    } catch (error) {
      console.error('Error writing file:', error);
      throw error;
    }
  },
);

handleOwned('fs:readFile', async (_e, filePath: string) => {
  try {
    return await getFsHandler().readFile(filePath);
  } catch (error) {
    console.error('Error reading file:', error);
    throw error;
  }
});

handleOwned('fs:stat', async (_e, filePath: string) => {
  try {
    return await getFsHandler().stat(filePath);
  } catch (error) {
    console.error('Error getting file stats:', error);
    throw error;
  }
});

handleOwned('fs:exists', async (_e, filePath: string) => {
  try {
    return await getFsHandler().exists(filePath);
  } catch (error) {
    console.error('Error checking file existence:', error);
    throw error;
  }
});

// Git Operations
handleOwned(
  'fs:cloneRepo',
  async (
    _e,
    repoPath: string,
    url: string,
    branch: string,
    shallowClone: boolean,
    username: string,
    password: string,
  ) => {
    try {
      await getFsHandler().cloneRepo(
        repoPath,
        url,
        branch,
        shallowClone,
        username,
        password,
      );
      return undefined;
    } catch (error) {
      console.error('Error cloning repository:', cloneLogEntry(error));
      return cloneRefusal(error);
    }
  },
);

handleOwned(
  'fs:getRemoteTarget',
  async (_e, repoPath: string, action: RemoteAction, branch: string) => {
    try {
      return await getFsHandler().getRemoteTarget(repoPath, action, branch);
    } catch (error) {
      console.error('Error reading the remote:', error);
      throw error;
    }
  },
);

handleOwned(
  'fs:fetchIncoming',
  async (
    _e,
    repoPath: string,
    branch: string,
    username: string,
    password: string,
    target: RemoteTarget,
  ) => {
    try {
      return await getFsHandler().fetchIncoming(
        repoPath,
        branch,
        username,
        password,
        target,
      );
    } catch (error) {
      console.error('Error fetching repository:', error);
      throw error;
    }
  },
);

handleOwned(
  'fs:applyIncoming',
  async (
    _e,
    repoPath: string,
    incoming: Incoming,
    branch: string,
    attemptMerge: boolean,
  ) => {
    try {
      return await getFsHandler().applyIncoming(
        repoPath,
        incoming,
        branch,
        attemptMerge,
      );
    } catch (error) {
      console.error('Error pulling repository:', error);
      throw error;
    }
  },
);

handleOwned('fs:readPullReview', (_e, repoPath: string, decisions: unknown) =>
  getFsHandler().readPullReview(repoPath, decisions),
);

handleOwned(
  'fs:applyReview',
  (
    _e,
    repoPath: string,
    commits: unknown,
    decisions: unknown,
    name: string,
    email: string,
  ) => getFsHandler().applyReview(repoPath, commits, decisions, name, email),
);

handleOwned('fs:putBackReview', (_e, repoPath: string) =>
  getFsHandler().putBackReview(repoPath),
);

handleOwned('fs:endReview', (_e, repoPath: string) =>
  getFsHandler().endReview(repoPath),
);

handleOwned('fs:isInMerge', async (_e, repoPath: string) => {
  try {
    return await getFsHandler().isInMerge(repoPath);
  } catch (error) {
    console.error('Error checking for an open merge:', error);
    throw error;
  }
});

handleOwned('fs:findUnresolved', async (_e, repoPath: string) => {
  try {
    return await getFsHandler().findUnresolved(repoPath);
  } catch (error) {
    console.error('Error reading the conflicts of a merge:', error);
    throw error;
  }
});

handleOwned(
  'fs:completeMerge',
  async (
    _e,
    repoPath: string,
    branch: string,
    authorName: string,
    authorEmail: string,
  ) => {
    try {
      return await getFsHandler().completeMerge(
        repoPath,
        branch,
        authorName,
        authorEmail,
      );
    } catch (error) {
      console.error('Error finishing a merge:', error);
      throw error;
    }
  },
);

handleOwned(
  'fs:pushRepo',
  async (
    _e,
    repoPath: string,
    username: string,
    password: string,
    target: RemoteTarget,
  ) => {
    try {
      return await getFsHandler().pushRepo(
        repoPath,
        username,
        password,
        target,
      );
    } catch (error) {
      console.error('Error pushing repository:', error);
      throw error;
    }
  },
);

handleOwned('fs:chooseProject', async (_e) => {
  try {
    return await getFsHandler().chooseProject();
  } catch (error) {
    console.error('Error choosing project:', error);
    throw error;
  }
});

handleOwned('fs:getRecentProjects', () => {
  try {
    return getFsHandler().getRecentProjects();
  } catch (error) {
    console.error('Error getting recent projects:', error);
    throw error;
  }
});

handleOwned('fs:removeRecentProject', (_e, id: string) => {
  try {
    return removeRecentProject(id);
  } catch (error) {
    console.error('Error removing recent project:', error);
    throw error;
  }
});

handleOwned(
  'fs:gitCommit',
  async (
    _e,
    repoPath: string,
    message: string,
    name: string,
    email: string,
    from: unknown,
    branch?: string,
  ) => {
    try {
      return await getFsHandler().gitCommit(
        repoPath,
        message,
        name,
        email,
        from,
        branch,
      );
    } catch (error) {
      console.error('Error committing changes:', error);
      throw error;
    }
  },
);

handleOwned('fs:addRecentProject', async (_e, id: string) => {
  try {
    return await getFsHandler().addRecentProject(id);
  } catch (error) {
    console.error('Error adding recent project:', error);
    throw error;
  }
});

handleOwned('fs:makeProjectsFolder', () => getFsHandler().makeProjectsFolder());

// The window names a project by its folder and never by a path.
handleOwned('fs:openProject', async (_e, id: string) => {
  try {
    return await getFsHandler().openProject(id, askToOpenAnyway);
  } catch (error) {
    console.error('Error opening project:', error);
    throw error;
  }
});

handleOwned('fs:closeProject', async () => {
  getFsHandler().closeProject();
});

handleOwned('fs:projectLocation', async (_e, id: string) => {
  try {
    return await getFsHandler().getProjectLocation(id);
  } catch (error) {
    console.error('Error locating project:', error);
    throw error;
  }
});

handleOwned('fs:showProjectInFolder', async (_e, id: string) => {
  try {
    shell.showItemInFolder(await getFsHandler().getProjectFolder(id));
  } catch (error) {
    console.error('Error showing project folder:', error);
    throw error;
  }
});

handleOwned('fs:getStashStatus', async (_e, repoPath: string) => {
  try {
    return await getFsHandler().getStashStatus(repoPath);
  } catch (error) {
    console.error('Error getting stash status:', error);
    throw error;
  }
});

handleOwned(
  'fs:getStatus',
  async (_e, repoPath: string, written?: string[]) => {
    try {
      return await getFsHandler().getStatus(repoPath, written);
    } catch (error) {
      console.error('Error getting git status:', error);
      throw error;
    }
  },
);

handleOwned(
  'fs:gitInitRepo',
  async (_e, repoPath: string, defaultBranch: string) => {
    try {
      return await getFsHandler().gitInitRepo(repoPath, defaultBranch);
    } catch (error) {
      console.error('Error initializing repository:', error);
      throw error;
    }
  },
);

handleOwned('fs:listRepoRemotes', async (_e, repoPath: string) => {
  try {
    return await getFsHandler().listRepoRemotes(repoPath);
  } catch (error) {
    console.error('Error listing remotes:', error);
    throw error;
  }
});

handleOwned('fs:getCurrentBranch', async (_e, repoPath: string) => {
  try {
    return await getFsHandler().getCurrentBranch(repoPath);
  } catch (error) {
    console.error('Error getting current branch:', error);
    throw error;
  }
});

handleOwned('fs:getAllGitBranches', async (_e, repoPath: string) => {
  try {
    return await getFsHandler().getAllGitBranches(repoPath);
  } catch (error) {
    console.error('Error getting all branches:', error);
    throw error;
  }
});

handleOwned(
  'fs:getGitConfig',
  async (_e, repoPath: string, configPath: string) => {
    try {
      return await getFsHandler().getGitConfig(repoPath, configPath);
    } catch (error) {
      console.error('Error getting git config:', error);
      throw error;
    }
  },
);

handleOwned(
  'fs:setGitConfig',
  async (_e, repoPath: string, configPath: string, value: string) => {
    try {
      return await getFsHandler().setGitConfig(repoPath, configPath, value);
    } catch (error) {
      console.error('Error setting git config:', error);
      throw error;
    }
  },
);

handleOwned('fs:gitCheckout', async (_e, repoPath: string, branch: string) => {
  try {
    return await getFsHandler().gitCheckout(repoPath, branch);
  } catch (error) {
    console.error('Error checking out branch:', error);
    throw error;
  }
});

handleOwned(
  'fs:gitAddRemote',
  async (_e, repoPath: string, remoteUrl: string) => {
    try {
      return await getFsHandler().gitAddRemote(repoPath, remoteUrl);
    } catch (error) {
      console.error('Error adding remote:', error);
      throw error;
    }
  },
);

handleOwned('fs:gitAdd', async (_e, repoPath: string, filePath: string) => {
  try {
    return await getFsHandler().gitAdd(repoPath, filePath);
  } catch (error) {
    console.error('Error adding file to git:', error);
    throw error;
  }
});

handleOwned(
  'fs:gitStage',
  async (
    _e,
    repoPath: string,
    added: string[],
    removed: string[],
    texts: Record<string, string>,
  ) => {
    try {
      return await getFsHandler().gitStage(repoPath, added, removed, texts);
    } catch (error) {
      console.error('Error staging files:', error);
      throw error;
    }
  },
);

handleOwned('fs:gitRemove', async (_e, repoPath: string, filePath: string) => {
  try {
    return await getFsHandler().gitRemove(repoPath, filePath);
  } catch (error) {
    console.error('Error removing file from git:', error);
    throw error;
  }
});

handleOwned(
  'fs:gitWriteRef',
  async (_e, repoPath: string, branch: string, commitHash: string) => {
    try {
      return await getFsHandler().gitWriteRef(repoPath, branch, commitHash);
    } catch (error) {
      console.error('Error writing git ref:', error);
      throw error;
    }
  },
);

handleOwned(
  'fs:revertFileToHEAD',
  async (_e, repoPath: string, filePath: string) => {
    try {
      return await getFsHandler().revertFileToHEAD(repoPath, filePath);
    } catch (error) {
      console.error('Error reverting file:', error);
      throw error;
    }
  },
);

handleOwned(
  'fs:getFolderStructure',
  async (
    _e,
    dir: string,
    repoPath: string,
    getContents: boolean,
    mustBeComplete?: boolean,
  ) => {
    try {
      return await getFsHandler().getFolderStructure(
        dir,
        repoPath,
        getContents,
        false,
        mustBeComplete,
      );
    } catch (error) {
      console.error('Error getting folder structure:', error);
      throw error;
    }
  },
);

handleOwned('fs:gitLog', async (_e, repoPath: string) => {
  try {
    return await getFsHandler().gitLog(repoPath);
  } catch (error) {
    console.error('Error getting git log:', error);
    throw error;
  }
});

handleOwned(
  'fs:gitResetIndex',
  async (_e, repoPath: string, relFilePath: string) => {
    try {
      return await getFsHandler().gitResetIndex(repoPath, relFilePath);
    } catch (error) {
      console.error('Error resetting index:', error);
      throw error;
    }
  },
);

handleOwned(
  'fs:gitResolveFile',
  async (_e, repoPath: string, relFilePath: string) => {
    try {
      return await getFsHandler().gitResolveFile(repoPath, relFilePath);
    } catch (error) {
      console.error('Error resolving file:', error);
      throw error;
    }
  },
);

handleOwned(
  'fs:gitStash',
  async (_e, repoPath: string, op: 'list' | 'pop' | 'push') => {
    try {
      return await getFsHandler().gitStash(repoPath, op);
    } catch (error) {
      console.error('Error with git stash:', error);
      throw error;
    }
  },
);

handleOwned('fs:readReview', (event, repoPath: string, id: number) =>
  getFsHandler().readReview(
    repoPath,
    (count) => {
      // A message for each file would take longer than comparing a small one.
      if (count % 50 === 1) event.sender.send('fs:reviewCount', id, count);
    },
    id,
  ),
);

handleOwned('fs:stopReview', (_e, id: number) => getFsHandler().stopReview(id));

handleOwned('fs:gitFacts', (_e, repoPath: string) =>
  getFsHandler().gitFacts(repoPath),
);

// File System Operations (continued)
handleOwned(
  'fs:copyFile',
  async (
    _e,
    src: string,
    dest: string,
    isOrdinary: boolean,
    isNew: boolean,
  ) => {
    try {
      return await getFsHandler().copyFile(src, dest, isOrdinary, isNew);
    } catch (error) {
      console.error('Error copying file:', error);
      throw error;
    }
  },
);

handleOwned('fs:rm', async (_e, filePath: string, recursive: boolean) => {
  try {
    return await getFsHandler().rm(filePath, recursive);
  } catch (error) {
    console.error('Error removing file/directory:', error);
    throw error;
  }
});

handleOwned('fs:removeEmptyFolder', (_e, folder: string) =>
  getFsHandler().removeEmptyFolder(folder),
);

handleOwned('fs:mkdir', async (_e, dirPath: string, recursive: boolean) => {
  try {
    return await getFsHandler().mkdir(dirPath, recursive);
  } catch (error) {
    console.error('Error creating directory:', error);
    throw error;
  }
});

handleOwned('fs:rename', async (_e, oldPath: string, newPath: string) => {
  try {
    return await getFsHandler().rename(oldPath, newPath);
  } catch (error) {
    console.error('Error renaming file:', error);
    throw error;
  }
});

handleOwned('fs:readdir', async (_e, dirPath: string) => {
  try {
    return await getFsHandler().readdir(dirPath);
  } catch (error) {
    console.error('Error reading directory:', error);
    throw error;
  }
});

handleOwned('fs:readPlayerConfig', async (_e) => {
  try {
    return await getFsHandler().readPlayerConfig();
  } catch (error) {
    console.error('Error reading directory:', error);
    throw error;
  }
});
handleOwned(
  'fs:writePlayerConfig',
  async (_e, content: Record<string, unknown>) => {
    try {
      return await getFsHandler().writePlayerConfig(content);
    } catch (error) {
      console.error('Error reading directory:', error);
      throw error;
    }
  },
);

handleOwned('userSettingsApi:getSSOConfig', () => {
  return store.get('ssoConfig');
});

handleOwned('userSettingsApi:setSSOConfig', (_e, config: unknown) =>
  saveSSOConfig(config),
);

// The sign-in window takes its colours from the product tokens in both appearances.
const signInColours = signInColoursFrom(productTokens);

handleOwned('userSettingsApi:loginSSO', (_e, byItself: unknown) =>
  signIn(byItself === true, signInColours),
);

handleOwned('userSettingsApi:renewSSO', () => renewSignIn());

handleOwned('userSettingsApi:logoutSSO', () =>
  signOut(() =>
    showWarning(
      'Sign out',
      'You are signed out, but the app could not save this. It may sign you in again the next time it starts.',
    ),
  ),
);

handleOwned('userSettingsApi:getGitAccounts', () => readGitAccounts());

handleOwned('userSettingsApi:saveGitAccount', (_e, account: unknown) =>
  saveGitAccount(account),
);

handleOwned('userSettingsApi:bindGitAccount', (_e, server: unknown) =>
  bindGitAccount(server),
);

handleOwned('userSettingsApi:removeGitAccount', (_e, origin: unknown) =>
  removeGitAccount(origin),
);

handleOwned('userSettingsApi:setGitUserConfig', (_e, author: unknown) =>
  saveGitAuthor(author),
);

handleOwned('userSettingsApi:getGitUserConfig', () => {
  return store.get('gitUserConfig') ?? null;
});

// Cert Manager
handleOwned('userSettingsApi:listCerts', () => {
  return listCerts();
});

handleOwned(
  'userSettingsApi:readCert',
  (_e, filename: string, contents: string) => readCert(filename, contents),
);

handleOwned(
  'userSettingsApi:addCert',
  (_e, filename: string, contents: string) => addCert(filename, contents),
);

handleOwned('userSettingsApi:removeCert', (_e, id: string) => removeCert(id));

// Handle frontend API calls to not deal with CORS errors due to electron running on localhost
// This should likely be solved in keycloak, but to deal with servers where we do not control keycloak
// we must instead proxy through
// main.ts

handleOwned('api:request', (_event, request: PageRequest) =>
  requestFromService(request),
);

/** Where the player reads the lesson, in the repository that a development app runs in. */
const playerLesson = 'apps/cc-cmi5-player/src/test/au/config.json';

// The editor opens the final launch link once the lesson is ready.
handleOwned(
  'cmi5:testInPlayer',
  async (_evt, auJson: string, playerUrl: string) => {
    try {
      if (app.isPackaged)
        throw new Error(
          'Test in Player is not available in the installed app.',
        );
      checkPlayerAddress(playerUrl);
      await fs.promises.mkdir(nodePath.dirname(playerLesson), {
        recursive: true,
      });
      await replaceFile(playerLesson, auJson, {
        onDiskLimit: (limit) =>
          console.warn(`The disk of the player does not support: ${limit}`),
      });
      return { success: true };
    } catch (err: any) {
      console.error('cmi5:testInPlayer failed', err);
      return { success: false, error: err?.message ?? String(err) };
    }
  },
);

// CMI5 Build Handler
handleOwned(
  'cmi5Build',
  async (
    _evt,
    projectPath: string,
    courseFolder: string,
    projectName: string,
  ) => {
    const coursePath = nodePath.join(projectPath, courseFolder);
    const { tempPath, courseData, warnings } = await builder.buildZip(
      resolveSafe(coursePath, App.isTestMode()),
      () => getFsHandler().getExportTree(coursePath),
      projectName,
      courseFolder,
      resolveSafe(projectPath, App.isTestMode()),
    );

    try {
      const { filePath, canceled } = await dialog.showSaveDialog({
        title: 'Save CMI5 package',
        defaultPath: nodePath.join(app.getPath('downloads'), `${projectName}`),
        filters: [{ name: 'ZIP Archive', extensions: ['zip'] }],
      });

      if (canceled || !filePath) {
        return { success: false, canceled: true };
      }

      await savePackage(tempPath, filePath);
      shell.showItemInFolder(filePath);

      return { success: true, canceled: false, filePath, courseData, warnings };
    } finally {
      await fs.promises.rm(tempPath, { force: true }).catch((err) => {
        console.warn('Failed to remove temp build file:', err);
      });
    }
  },
);

/** What the page chooses for a program. The program and its folder are the app's own choice. */
type PanelSize = Pick<StartOptions, 'cols' | 'rows'>;

// Claude CLI Handlers
handleOwned('claude:start', (e, { cols, rows }: PanelSize = {}) => {
  return startClaudeSession(e.sender, { cols, rows, cwd: getLocalFsBase() });
});

handleOwned('claude:input', (_e, sessionId: string, data: string) => {
  inputToSession(sessionId, data);
});

handleOwned(
  'claude:resize',
  (_e, sessionId: string, cols: number, rows: number) => {
    resizeSession(sessionId, cols, rows);
  },
);

handleOwned('claude:stop', (_e, sessionId: string) => {
  stopSession(sessionId);
});

// Codex CLI Handlers
handleOwned('codex:start', async (e, { cols, rows }: PanelSize = {}) => {
  const isCancelled = watchStart(e.sender);
  const access = await prepareCodex();
  if (isCancelled()) throw new Error('Codex was ended before it started.');
  const size = { cols, rows, cwd: getLocalFsBase() };
  if (access.tools === 'ready')
    return {
      ...startCodexSession(e.sender, size, access),
      tools: access.tools,
    };
  return {
    ...startCodexSession(e.sender, size),
    tools: access.tools,
    problem: access.problem,
  };
});

handleOwned('codex:input', (_e, sessionId: string, data: string) => {
  inputToSession(sessionId, data);
});

handleOwned(
  'codex:resize',
  (_e, sessionId: string, cols: number, rows: number) => {
    resizeSession(sessionId, cols, rows);
  },
);

handleOwned('codex:stop', (e, sessionId: string) => {
  // The page has no ID yet while a start is being prepared.
  if (sessionId) stopSession(sessionId);
  else cancelStarts(e.sender);
});

// Terminal Handlers (direct OS shell)
handleOwned('terminal:start', (e, { cols, rows }: PanelSize = {}) => {
  return startPtySession(e.sender, 'terminal', {
    cols,
    rows,
    command: defaultShell(),
    cwd: getLocalFsBase(),
  });
});

handleOwned('terminal:input', (_e, sessionId: string, data: string) => {
  inputToSession(sessionId, data);
});

handleOwned(
  'terminal:resize',
  (_e, sessionId: string, cols: number, rows: number) => {
    resizeSession(sessionId, cols, rows);
  },
);

handleOwned('terminal:stop', (_e, sessionId: string) => {
  stopSession(sessionId);
});

// Quitting closes the window without the first of these events, and on macOS
// the app goes on after it.
const closeProject = () => fsHandler?.closeProject();
app.on('window-all-closed', closeProject);
app.on('will-quit', closeProject);

app.on('web-contents-created', (_e, wc) => endSessionsWithPage(wc));

export default class Main {
  /**
   * Whether this process is the one to start the app. An installer runs the
   * app for steps of its own, which have to finish while the app is open, so
   * they come before the lock. Without the lock the app is open already.
   */
  static initialize(): boolean {
    return !SquirrelEvents.handleEvents() && takeInstanceLock(app);
  }

  static bootstrapServices() {
    applyCustomCerts();
    app.whenReady().then(() => {
      prepareCodex().catch((e) => console.error('Could not prepare Codex:', e));
    });
  }

  static bootstrapApp() {
    App.main(app, BrowserWindow);
  }

  static bootstrapAppEvents() {
    ElectronEvents.bootstrapElectronEvents();

    if (!App.isDevelopmentMode()) {
      UpdateEvents.initAutoUpdateService();
    }
  }
}

// Quitting does not stop this file, so everything that writes a file, starts a
// server or opens a window is started here and nowhere above.
if (Main.initialize()) {
  Main.bootstrapServices();
  Main.bootstrapApp();
  Main.bootstrapAppEvents();
} else {
  app.quit();
}
