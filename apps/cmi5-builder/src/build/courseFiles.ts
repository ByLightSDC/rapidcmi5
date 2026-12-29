import path, { posix } from 'node:path';
import { realpath } from 'node:fs/promises';
import type { Nodes } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import {
  CourseData,
  flattenFolders,
  FolderStruct,
  getLessonFolder,
  moveToFolder,
  plainPath,
  RC5_FILENAME,
} from '@rapid-cmi5/cmi5-build-common';
import { contains } from '../fileSystem/fileSystem';
import { finishLinks, OutsideLinks } from '../fileSystem/outsideLinks';

function decodeEntities(value: string) {
  return value.replace(/&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]+);/gi, (entity) => {
    const paragraph = fromMarkdown(entity).children[0];
    const text = paragraph?.type === 'paragraph' && paragraph.children[0];
    return text && text.type === 'text' ? text.value : entity;
  });
}

function localReferences(text: string) {
  const urls = new Set<string>();
  const definitions = new Map<string, string>();
  const references = new Set<string>();
  // The Markdown parser handles escapes, nested parentheses and reference links.
  function visit(node: Nodes) {
    if (node.type === 'link' || node.type === 'image') urls.add(node.url);
    if (node.type === 'definition' && !definitions.has(node.identifier))
      definitions.set(node.identifier, node.url);
    if (node.type === 'linkReference' || node.type === 'imageReference')
      references.add(node.identifier);
    if ('children' in node) node.children.forEach(visit);
  }
  fromMarkdown(text).children.forEach(visit);
  for (const key of references) {
    const url = definitions.get(key);
    if (url) urls.add(url);
  }

  // Quiz questions can hold HTML inside a JSON string.
  const html = text.replaceAll('\\"', '"');
  for (const match of html.matchAll(
    /\b(src|href|poster|avatar|data|srcset)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi,
  )) {
    const value = decodeEntities(match[2] ?? match[3] ?? match[4]);
    if (match[1].toLowerCase() === 'srcset') {
      for (const entry of value.split(','))
        urls.add(entry.trim().split(/\s+/)[0]);
    } else urls.add(value);
  }
  for (const match of html.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi))
    urls.add(decodeEntities(match[1]));
  for (const match of text.matchAll(/"path"\s*:\s*"([^"]+)"/g))
    urls.add('Assets/Downloads/' + match[1]);
  return urls;
}

function decodePath(url: string) {
  const value = url.split(/[?#]/)[0];
  try {
    return decodeURIComponent(value);
  } catch {
    // A percent sign can be part of a file name.
    return value;
  }
}

function isHidden(file: string) {
  return file.split('/').some((part) => part.startsWith('.'));
}

/**
 * Selects the files of the course folder to copy alongside the player. Throws when
 * a link that leads outside the course folder has one of them.
 */
export async function courseFiles(
  tree: FolderStruct[],
  folder: string,
  course: CourseData,
  inputPath: string,
  outside: OutsideLinks,
) {
  const files = flattenFolders(moveToFolder(tree, folder)).filter(
    (file) => !file.isBranch,
  );
  const prefix = folder ? folder + '/' : '';
  const getName = (file: FolderStruct) => file.id.slice(prefix.length);
  const names = new Set(files.map(getName));
  const included = new Set(['', RC5_FILENAME]);
  const root = await realpath(inputPath);
  const warnings: string[] = [];
  const slidePaths = new Set(
    course.blocks.flatMap((block) =>
      block.aus.flatMap((au) =>
        au.slides.map((slide) => plainPath(slide.filepath)),
      ),
    ),
  );

  function include(file: string) {
    outside.need(file);
    included.add(file);
    for (let dir = posix.dirname(file); dir !== '.'; dir = posix.dirname(dir))
      included.add(dir);
  }
  function includeFolder(dir: string) {
    for (const name of names) {
      if ((dir === '.' || name.startsWith(dir + '/')) && !isHidden(name))
        include(name);
    }
  }
  /** Finds the course file that a link of a lesson page leads to. */
  function findLinked(page: string, url: string) {
    const link = decodePath(url).replaceAll('\\', '/');
    const target = posix.join(page, link);
    if (/^(?:[a-z]:|\/)/i.test(link) || !target.startsWith(prefix)) return;
    const name = target.slice(prefix.length);
    if (names.has(name)) return name;
    // The names behind some links are not known, so the link stands for them.
    const place = outside.find(name);
    return place !== undefined && names.has(place) ? place : undefined;
  }
  function includeLinked(slide: string, text: string, page: string) {
    for (const url of localReferences(text)) {
      if (!url || /^(?:[a-z][\w+.-]*:|\/\/|[?#])/i.test(url)) continue;
      const asset = findLinked(page, url);
      if (!asset || isHidden(asset)) {
        warnings.push(`Slide "${slide}" could not include "${url}".`);
        continue;
      }
      include(asset);
      // A web page can load files from anywhere in the course.
      if (/\.html?$/i.test(asset)) includeFolder('.');
    }
  }

  async function readPage(file: FolderStruct) {
    const name = getName(file);
    const text = outside.find(name) ? await outside.read(name) : file.content;
    return text?.toString() ?? '';
  }

  const lessons = course.blocks.flatMap(({ blockName, aus }) =>
    aus.map((au) => ({ au, folder: String(getLessonFolder(blockName, au)) })),
  );
  for (const { au, folder: lessonFolder } of lessons) {
    // The build uses the same slide files. A short path can match several files.
    const pages = au.slides.map(({ filepath, content }) => {
      const recorded =
        typeof filepath === 'string'
          ? plainPath(filepath.replaceAll('\\', '/'))
          : '';
      const exact = files.find((file) => file.id === recorded);
      const matches = recorded.trim()
        ? files.filter(
            (file) => !slidePaths.has(file.id) && file.id.endsWith(recorded),
          )
        : [];
      const sources = exact
        ? [exact]
        : matches.filter((file, index) => !index || !isHidden(getName(file)));
      const saved = typeof content === 'string' ? content : '';
      const isClear = sources.length
        ? sources.length === 1
        : recorded.trim() !== '' &&
          (content === undefined || content === saved);
      return { recorded, sources, saved, isClear };
    });

    const holdsFiles = (dir: string) =>
      files.some((file) => file.id.startsWith(dir + '/'));
    const dir = posix
      .normalize(lessonFolder.replaceAll('\\', '/'))
      .replace(/\/$/, '');
    // A course without slides is built under its name on disk, which the folder
    // of the lesson does not have to start with.
    const moved = prefix + dir.slice(dir.indexOf('/') + 1);
    const page =
      !pages.length && !holdsFiles(dir) && holdsFiles(moved) ? moved : dir;
    const lesson = posix.normalize(page.slice(prefix.length));

    if (`${page}/`.startsWith(prefix)) outside.need(lesson);
    const hasSource = pages.some(({ sources }) => sources.length > 0);
    if (
      !`${page}/`.startsWith(prefix) ||
      (!holdsFiles(page) && (!au.dirPath || hasSource))
    ) {
      // The files of the lesson can be anywhere in the course.
      includeFolder('.');
    } else if (!au.dirPath || pages.some(({ isClear }) => !isClear)) {
      includeFolder(lesson);
    } else {
      includeFolder(posix.join(lesson, 'Assets'));
    }

    for (const { recorded, sources, saved } of pages) {
      for (const source of sources) {
        include(getName(source));
        includeLinked(source.id, await readPage(source), page);
      }
      if (sources.length) continue;
      if (recorded.startsWith(prefix))
        outside.need(recorded.slice(prefix.length));
      const name = posix.basename(recorded);
      if (/^slide-\d+\.md$/i.test(name) && names.has(name)) include(name);
      includeLinked(recorded, saved, page);
    }
    // A lesson can retain numbered pages while its navigation is empty.
    if (!pages.length) {
      for (const file of files) {
        const name = getName(file);
        if (
          posix.dirname(name) === lesson &&
          /^slide-\d+\.md$/i.test(posix.basename(name))
        ) {
          include(name);
          includeLinked(file.id, await readPage(file), page);
        }
      }
    }

    const logos = course.courseTheme?.logo;
    for (const value of [
      logos?.light?.relativePath,
      logos?.dark?.relativePath,
    ]) {
      if (!value || /^(?:https?:|data:|\/\/)/i.test(value)) continue;
      const url = String(value);
      const file = findLinked(page, url);
      if (
        file &&
        (included.has(file) ||
          contains(root, await realpath(path.join(root, file))))
      )
        include(file);
      else
        warnings.push(`Lesson "${au.auName}" could not include logo "${url}".`);
    }
  }
  finishLinks(outside);
  warnings.forEach((warning) => console.warn(warning));
  const omitted = [...names].filter((name) => !included.has(name)).length;
  console.log(
    `${omitted} file${omitted === 1 ? '' : 's'} left out of the course package.`,
  );
  return included;
}
