import path from 'node:path';
import {
  CourseData,
  flattenFolders,
  FolderStruct,
  moveToFolder,
  RC5_FILENAME,
} from '@rapid-cmi5/cmi5-build-common';

function localAssets(text: string, lesson: string) {
  const paths = new Set<string>();
  function add(value: string) {
    let file;
    try {
      file = decodeURIComponent(value.split(/[?#]/)[0]);
    } catch {
      return;
    }
    if (/^(?:[a-z]+:|[/\\])/i.test(file)) return;
    const relative = path.posix.join(lesson, file.replaceAll('\\', '/'));
    if (relative.split('/').some((part) => part.startsWith('.'))) return;
    paths.add(relative);
  }

  for (const match of text.matchAll(
    /\b(?:src|href|poster|avatar)\s*=\s*(?:"([^"]+)"|'([^']+)')/gi,
  )) {
    add(match[1] ?? match[2]);
  }
  for (const match of text.matchAll(/\]\(\s*(?:<([^>]+)>|([^\s)]+))/g)) {
    add(match[1] ?? match[2]);
  }
  for (const match of text.matchAll(/"path"\s*:\s*"([^"]+)"/g)) {
    add('Assets/Downloads/' + match[1]);
  }
  return paths;
}

/** Selects the source files for the player and the files to copy alongside it. */
export function courseFiles(
  tree: FolderStruct[],
  folder: string,
  course: CourseData,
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
  function include(file: string) {
    if (!byName.has(file)) return;
    included.add(file);
    for (
      let dir = path.posix.dirname(file);
      dir !== '.';
      dir = path.posix.dirname(dir)
    ) {
      included.add(dir);
    }
  }
  function includeSlide(file: string, saved = '') {
    include(file);
    const text = byName.get(file)?.content?.toString() ?? saved;
    for (const asset of localAssets(text, path.posix.dirname(file)))
      include(asset);
  }

  for (const { aus } of course.blocks) {
    for (const au of aus) {
      // A lesson can retain its numbered slide files while its navigation is empty.
      if (!au.slides.length && au.dirPath) {
        const lesson = au.dirPath
          .replaceAll('\\', '/')
          .split('/')
          .slice(1)
          .join('/');
        for (const file of byName.keys()) {
          if (
            path.posix.dirname(file) === lesson &&
            /^slide-\d+\.md$/i.test(path.posix.basename(file))
          ) {
            includeSlide(file);
          }
        }
      }
      for (const slide of au.slides) {
        if (typeof slide.filepath !== 'string') continue;
        const recorded = slide.filepath.replaceAll('\\', '/');
        if (!recorded.startsWith(prefix)) continue;
        const file = recorded.slice(prefix.length);
        const source = byName.get(file);
        if (source) {
          inputs.push(source);
        } else {
          // A numbered page moved to the course root stays in the archive only.
          const name = path.posix.basename(file);
          if (/^slide-\d+\.md$/i.test(name)) include(name);
        }
        includeSlide(file, slide.content);
      }
    }
  }
  return { inputs, included };
}
