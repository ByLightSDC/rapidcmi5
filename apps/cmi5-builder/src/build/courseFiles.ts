import path, { posix } from 'node:path';
import { realpath } from 'node:fs/promises';
import type { Nodes } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import {
  CourseData,
  flattenFolders,
  FolderStruct,
  moveToFolder,
  RC5_FILENAME,
} from '@rapid-cmi5/cmi5-build-common';
import { contains, resolveLinks } from '../fileSystem/outputLinks';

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
    if (node.type === 'definition') definitions.set(node.identifier, node.url);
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

function outside(file: string) {
  return (
    file === '..' || file.startsWith('../') || /^(?:[a-z]:|\/)/i.test(file)
  );
}

/** Selects the source files for the player and the files to copy alongside it. */
export async function courseFiles(
  tree: FolderStruct[],
  folder: string,
  course: CourseData,
  inputPath: string,
) {
  const files = flattenFolders(moveToFolder(tree, folder)).filter(
    (file) => !file.isBranch,
  );
  const prefix = folder ? folder + '/' : '';
  const byName = new Map(
    files.map((file) => [file.id.slice(prefix.length), file]),
  );
  const inputs = files.filter((file) => file.id === prefix + RC5_FILENAME);
  const included = new Set(['', RC5_FILENAME]);
  const root = await realpath(inputPath);
  const lessons = course.blocks.flatMap((block) => block.aus);
  const slidePaths = new Set(
    lessons.flatMap((au) => au.slides.map((slide) => slide.filepath)),
  );

  function include(file: string) {
    if (!byName.has(file)) return false;
    included.add(file);
    for (let dir = posix.dirname(file); dir !== '.'; dir = posix.dirname(dir))
      included.add(dir);
    return true;
  }
  function includeFolder(dir: string) {
    for (const name of byName.keys()) {
      if (
        name.startsWith(dir + '/') &&
        !name.split('/').some((part) => part.startsWith('.'))
      )
        include(name);
    }
  }
  function includeSlide(file: string, lesson: string, saved = '') {
    include(file);
    const text = byName.get(file)?.content?.toString() ?? saved;
    for (const url of localReferences(text)) {
      if (!url || /^(?:[a-z][\w+.-]*:|\/\/|[?#])/i.test(url)) continue;
      const decoded = decodePath(url).replaceAll('\\', '/');
      const asset = posix.join(lesson, decoded);
      if (
        /^(?:[a-z]:|\/)/i.test(decoded) ||
        asset.split('/').some((part) => part.startsWith('.')) ||
        !include(asset)
      ) {
        console.warn(`Slide "${file}" could not include "${url}".`);
      } else if (/\.html?$/i.test(asset)) {
        const dir = posix.dirname(asset);
        if (dir !== '.' && dir !== lesson) includeFolder(dir);
      }
    }
  }

  for (const au of lessons) {
    const dir = au.dirPath?.replaceAll('\\', '/');
    const lesson = dir?.startsWith(prefix)
      ? dir.slice(prefix.length)
      : !au.slides.length && dir?.includes('/')
        ? dir.slice(dir.indexOf('/') + 1)
        : dir;
    const pages = au.slides.map((slide) => {
      const recorded =
        typeof slide.filepath === 'string'
          ? slide.filepath.replaceAll('\\', '/')
          : '';
      const source = recorded.trim()
        ? (files.find((node) => node.id === recorded) ??
          files.find(
            (node) => !slidePaths.has(node.id) && node.id.endsWith(recorded),
          ))
        : undefined;
      if (source) inputs.push(source);
      const file = source
        ? source.id.slice(prefix.length)
        : recorded.startsWith(prefix)
          ? recorded.slice(prefix.length)
          : recorded;
      return { slide, file, source };
    });
    const pageDir = posix
      .normalize(lesson || posix.dirname(pages[0]?.file || '.'))
      .replace(/\/$/, '');
    includeFolder(posix.join(pageDir, 'Assets'));
    const logos = course.courseTheme?.logo;
    for (const url of [logos?.light?.relativePath, logos?.dark?.relativePath]) {
      if (!url || /^(?:https?:|data:)/i.test(url)) continue;
      const decoded = decodePath(url).replaceAll('\\', '/');
      const file = posix.join(pageDir, decoded);
      if (
        /^(?:[a-z]:|\/)/i.test(decoded) ||
        outside(file) ||
        !contains(root, await resolveLinks(path.join(root, file)))
      ) {
        throw new Error(`Theme logo "${url}" is outside the course folder.`);
      }
      if (!include(file))
        console.warn(`Lesson "${au.auName}" could not include logo "${url}".`);
    }
    // A lesson can retain numbered pages while its navigation is empty.
    if (!pages.length) {
      for (const file of byName.keys()) {
        if (
          posix.dirname(file) === pageDir &&
          /^slide-\d+\.md$/i.test(posix.basename(file))
        )
          includeSlide(file, pageDir);
      }
    }
    for (const { slide, file, source } of pages) {
      if (!source && /^slide-\d+\.md$/i.test(posix.basename(file)))
        include(posix.basename(file));
      includeSlide(file, lesson ? pageDir : posix.dirname(file), slide.content);
    }
  }
  const omitted = files.filter(
    (file) => !included.has(file.id.slice(prefix.length)),
  ).length;
  console.log(
    `${omitted} file${omitted === 1 ? '' : 's'} left out of the course package.`,
  );
  return { inputs, included };
}
