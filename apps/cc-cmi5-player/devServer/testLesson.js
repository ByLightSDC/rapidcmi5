const AdmZip = require('adm-zip');
const express = require('express');
const fs = require('fs');
const path = require('path');

// The parent of the player's address, so that the player finds these files:
//   /course/blocks/name/RC5.yaml       -> <root>/RC5.yaml
//   /course/blocks/name/au/config.json -> <root>/au/config.json
//   /course/blocks/name/au/Assets/...  -> <root>/au/Assets/...
const LESSON_URL = '/course/blocks/name';

// A course with an hour of compressed video fits in 1 GiB. The server holds the
// upload in memory while it unpacks it, so the size needs an upper end.
const MAX_BODY_BYTES = 1024 ** 3;

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

// An upload is unpacked in a folder of this name inside the root.
const UPLOAD_FOLDER = '.incoming-';

/** An error whose message is meant for the person who sent the request. */
const refusal = (status, message) =>
  Object.assign(new Error(message), { status });

/** Reads a comma separated list of origins, as in http://editor.example.com:4200. */
function parseOrigins(list) {
  return list
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const url = URL.canParse(entry) ? new URL(entry) : undefined;
      // The address of a bare origin is the origin and a slash. A user name, a
      // path or a query makes it longer. The host of a page never holds a star
      // or a semicolon, although URL reads them.
      if (
        !['http:', 'https:'].includes(url?.protocol) ||
        url.href !== `${url.origin}/` ||
        /[*;]/.test(url.hostname)
      ) {
        throw new Error(
          `"${entry}" in PLAYER_EDITOR_ORIGINS is not an origin. Write only the scheme, the host and the port, like http://editor.example.com:4200.`,
        );
      }
      return url.origin;
    });
}

/** True for http on this computer, written the way a browser writes it. */
function isLocalOrigin(origin) {
  if (!URL.canParse(origin)) return false;
  const url = new URL(origin);
  return (
    url.protocol === 'http:' &&
    LOCAL_HOSTS.includes(url.hostname) &&
    url.origin === origin
  );
}

/**
 * Lets pages on this computer and on the added origins in, and answers a page on
 * any other origin with 403.
 *
 * A browser names the origin on every POST and on every read from another
 * origin. A request without one is the player reading its own files, a link that
 * was opened, or a tool like curl, so it is let through.
 */
function limitOrigins(extraOrigins) {
  return (req, res, next) => {
    const { origin } = req.headers;
    res.vary('Origin');
    if (origin === undefined) return next();
    if (!isLocalOrigin(origin) && !extraOrigins.includes(origin)) {
      return res.status(403).json({
        success: false,
        error: `The player's development server does not answer pages on ${origin}. The player's README says how to add an origin.`,
      });
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    return next();
  };
}

/**
 * Passes over a file that a link in the root leads to outside of it, and over
 * the folders of an upload.
 */
function skipOtherFiles(root) {
  return (req, _res, next) => {
    let isServed;
    try {
      const file = fs.realpathSync(
        path.join(root, decodeURIComponent(req.path)),
      );
      const realRoot = fs.realpathSync(root);
      // Some file systems find a folder by its name in capital letters too.
      isServed =
        file === realRoot ||
        (file.startsWith(realRoot + path.sep) &&
          !file
            .slice(realRoot.length + 1)
            .toLowerCase()
            .startsWith(UPLOAD_FOLDER));
    } catch {
      // There is no such file, so the next handler gives the usual answer.
      return next();
    }
    return isServed ? next() : next('router');
  };
}

/** Collects the body, or refuses it as soon as it is known to be too large. */
function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const refuse = () =>
      reject(
        refusal(
          413,
          `The test lesson is larger than ${Math.floor(maxBytes / 1024 ** 2)} MiB, which is the most the player takes.`,
        ),
      );
    if (Number(req.headers['content-length']) > maxBytes) {
      refuse();
      return;
    }
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        // The rest is read and dropped, so that the sender gets the answer.
        chunks.length = 0;
        refuse();
      } else {
        chunks.push(chunk);
      }
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/**
 * True for a relative path with forward slashes that stays below its folder on
 * every platform. A backslash or a drive letter has a meaning only on Windows,
 * and is refused everywhere so that a course behaves the same on each computer.
 */
const staysInside = (name) =>
  typeof name === 'string' &&
  !/^[a-z]:|\\|\0/i.test(name) &&
  name.split('/').every((part) => !['', '.', '..'].includes(part));

/** Returns a folder parameter of the query after checking it. */
function folderParam(query, name) {
  const folder = query[name];
  if (!staysInside(folder)) {
    throw refusal(400, `${name} has to be the path of a folder in the zip.`);
  }
  return folder;
}

/** Lists the files of a zip folder with the place each one gets in the root. */
function filesBelow(zip, zipFolder, target) {
  const prefix = `${zipFolder}/`;
  return zip
    .getEntries()
    .filter((entry) => !entry.isDirectory && entry.entryName.startsWith(prefix))
    .map((entry) => {
      const name = entry.entryName.slice(prefix.length);
      if (!staysInside(name)) {
        throw refusal(
          400,
          `Nothing was loaded, because the zip entry "${entry.entryName}" does not fit inside the test folder.`,
        );
      }
      return { name: `${target}/${name}`, read: () => entry.getData() };
    });
}

const exists = (file) =>
  fs.lstatSync(file, { throwIfNoEntry: false }) !== undefined;

/** True when a folder holds a file, or when it cannot be read to find out. */
function mayHoldFiles(folder) {
  if (!exists(folder)) return false;
  try {
    return fs
      .readdirSync(folder, { recursive: true, withFileTypes: true })
      .some((item) => !item.isDirectory());
  } catch {
    return true;
  }
}

/** Removes a folder of an upload. What stays behind does not affect a lesson. */
function removeLeftovers(folder) {
  try {
    fs.rmSync(folder, { recursive: true, force: true });
  } catch (error) {
    console.warn(`${folder} can be deleted by hand. ${error.message}`);
  }
}

/**
 * Replaces the named parts of the test folder with the given files. A part that
 * has no files is removed.
 *
 * All files are first written to a new folder beside the parts. Then the old
 * parts move into that folder and the new ones out of it. When a step fails, the
 * moves are undone, so the previous lesson is complete again. Moving a part also
 * replaces a link of that name instead of writing through it.
 */
function replaceParts(root, parts, files) {
  const lessonFolder = path.join(root, 'au');
  if (fs.lstatSync(lessonFolder, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw refusal(
      409,
      `${lessonFolder} is a link to another folder. Remove the link and load the lesson again.`,
    );
  }
  fs.mkdirSync(lessonFolder, { recursive: true });

  const upload = fs.mkdtempSync(path.join(root, UPLOAD_FOLDER));
  const incoming = path.join(upload, 'new');
  const previous = path.join(upload, 'previous');
  const moves = [];
  const move = (from, to) => {
    if (!exists(from)) return;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
    moves.unshift({ from, to });
  };

  try {
    for (const { name, read } of files) {
      const file = path.join(incoming, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, read());
    }
    for (const part of parts) {
      move(path.join(root, part), path.join(previous, part));
    }
    for (const part of parts) {
      move(path.join(incoming, part), path.join(root, part));
    }
  } catch (error) {
    let isRestored = true;
    for (const { from, to } of moves) {
      try {
        fs.renameSync(to, from);
      } catch {
        // The other parts are still put back, and the message below tells it.
        isRestored = false;
      }
    }
    if (!isRestored) {
      const place = mayHoldFiles(previous)
        ? ` Its missing files are in ${previous}.`
        : '';
      throw new Error(
        `The lesson was not loaded, and the previous one could not be put back completely.${place} ${error.message}`,
      );
    }
    removeLeftovers(upload);
    throw error;
  }
  removeLeftovers(upload);
}

/** Takes the JSON of a lesson that has no files of its own. */
function loadConfig(root, _query, body) {
  try {
    JSON.parse(body.toString('utf-8'));
  } catch (error) {
    throw refusal(400, `The lesson is not valid JSON. ${error.message}`);
  }
  replaceParts(
    root,
    ['au/config.json'],
    [{ name: 'au/config.json', read: () => body }],
  );
  return {};
}

/**
 * Takes a course zip and loads one lesson of it.
 *
 * lessonDirPath is the folder of the lesson in the zip, for example
 * compiled_course/blocks/sandbox/intro. courseDirPath is optional and is the
 * folder of the course, for example compiled_course/blocks/sandbox. With it, the
 * RC5.yaml and the Assets of the course are loaded too. A script can call this
 * without the server.
 */
function loadLessonZip(root, query, body) {
  const lessonDir = folderParam(query, 'lessonDirPath');
  const courseDir = query['courseDirPath']
    ? folderParam(query, 'courseDirPath')
    : undefined;

  let zip;
  try {
    zip = new AdmZip(body);
  } catch (error) {
    throw refusal(400, `The upload is not a zip file. ${error.message}`);
  }

  const config = zip.getEntry(`${lessonDir}/config.json`);
  if (!config) {
    throw refusal(
      400,
      `config.json not found at ${lessonDir}/config.json in zip`,
    );
  }

  const parts = ['au/Assets', 'au/config.json'];
  const assets = filesBelow(zip, `${lessonDir}/Assets`, 'au/Assets');
  const files = [
    ...assets,
    { name: 'au/config.json', read: () => config.getData() },
  ];

  const courseAssets = courseDir
    ? filesBelow(zip, `${courseDir}/Assets`, 'Assets')
    : [];
  const courseYaml = courseDir ? zip.getEntry(`${courseDir}/RC5.yaml`) : null;
  if (courseDir) parts.unshift('RC5.yaml', 'Assets');
  if (courseYaml) {
    files.push({ name: 'RC5.yaml', read: () => courseYaml.getData() });
  }

  replaceParts(root, parts, [...files, ...courseAssets]);
  return {
    assetsCount: assets.length,
    courseAssetsCount: courseAssets.length,
    rc5YamlExtracted: Boolean(courseYaml),
  };
}

function createRouter({
  root,
  editorOrigins = '',
  maxBodyBytes = MAX_BODY_BYTES,
}) {
  const answer = (load) => async (req, res) => {
    try {
      const body = await readBody(req, maxBodyBytes);
      res.json({ success: true, ...load(root, req.query, body) });
    } catch (error) {
      res
        .status(error.status ?? 500)
        .json({ success: false, error: error.message });
    }
  };

  const router = express.Router();
  router.use(limitOrigins(parseOrigins(editorOrigins)));
  router.use(
    LESSON_URL,
    skipOtherFiles(root),
    // Without the dotfiles option, a file in a folder like .images is served and
    // a file like .DS_Store is not.
    express.static(root, { index: false }),
  );
  router.options(['/test-config', '/upload-lesson-zip'], (_req, res) => {
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.sendStatus(204);
  });
  router.post('/test-config', answer(loadConfig));
  router.post('/upload-lesson-zip', answer(loadLessonZip));
  return router;
}

/**
 * Adds the test lesson to the middlewares of webpack-dev-server.
 *
 * It goes right behind the server's own checks of the Host header and of cross
 * site requests, because a route added to the app directly runs before them. It
 * stays ahead of the player's files and of the fallback to index.html.
 */
function addTestLesson(middlewares, options) {
  const lastCheck = middlewares.findIndex(
    ({ name }) => name === 'cross-origin-header-check',
  );
  if (lastCheck === -1) {
    throw new Error('webpack-dev-server no longer lists its request checks.');
  }
  return [
    ...middlewares.slice(0, lastCheck + 1),
    { name: 'test-lesson', middleware: createRouter(options) },
    ...middlewares.slice(lastCheck + 1),
  ];
}

module.exports = { addTestLesson, loadLessonZip };
