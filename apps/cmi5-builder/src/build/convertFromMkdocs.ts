import path from 'path';
import fs from 'fs/promises';
import yaml from 'js-yaml';
import {
  cleanMkdocs,
  CourseAU,
  CourseBlock,
  CourseData,
  FolderStruct,
  generateCourseJson,
  RC5_VERSION,
  sanitizeName,
  SlideType,
} from '@rapid-cmi5/cmi5-build-common';
import { contains } from '../fileSystem/fileSystem';
import { finishLinks, OutsideLinks } from '../fileSystem/outsideLinks';

type NavEntry = Record<string, string | NavEntry[]>;
type SlideEntry = {
  title: string;
  sourcePath: string;
  ancestors: string[];
};

type MkdocsConfig = {
  site_name?: string;
  repo_url?: string;
  docs_dir?: string;
  nav?: NavEntry[];
};

async function parseMkdocsConfig(
  folderStructure: FolderStruct[],
  outside: OutsideLinks,
): Promise<MkdocsConfig> {
  const file = folderStructure.find(
    (node) => node.name === 'mkdocs.yaml' || node.name === 'mkdocs.yml',
  );
  const text =
    file && outside.need(file.name)
      ? await outside.read(file.name)
      : file?.content;
  if (!file || !text) {
    throw new Error('mkdocs.yaml or mkdocs.yml not found in the course folder');
  }

  // MkDocs permits this Python YAML tag, which js-yaml cannot resolve.
  const content = text
    .toString()
    .replaceAll(
      'format: !!python/name:pymdownx.superfences.fence_code_format',
      '',
    );
  const config = yaml.load(content) as MkdocsConfig;
  if (!Array.isArray(config?.nav)) {
    throw new Error(`${file.name} has no nav list`);
  }
  return config;
}

function collectSlides(
  nav: NavEntry[],
  ancestors: string[] = [],
): SlideEntry[] {
  const slides: SlideEntry[] = [];
  for (const entry of nav) {
    for (const [title, value] of Object.entries(entry)) {
      if (Array.isArray(value)) {
        slides.push(...collectSlides(value, [...ancestors, title]));
      } else if (
        typeof value === 'string' &&
        /\.md(?:own)?(?:#.*)?$/i.test(value)
      ) {
        slides.push({ title, sourcePath: value.split('#')[0], ancestors });
      }
    }
  }
  return slides;
}

function indexFiles(
  nodes: FolderStruct[],
  prefix = '',
): Map<string, FolderStruct> {
  const files = new Map<string, FolderStruct>();
  for (const node of nodes) {
    const filename = path.posix.join(prefix, node.name);
    if (node.isBranch) {
      for (const [name, file] of indexFiles(node.children ?? [], filename)) {
        files.set(name, file);
      }
    } else {
      files.set(filename, node);
    }
  }
  return files;
}

function uniqueName(name: string, used: Set<string>): string {
  const base = sanitizeName(name) || 'untitled';
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${base}-${suffix++}`;
  }
  used.add(candidate);
  return candidate;
}

function uniqueFilename(filename: string, used: Set<string>): string {
  const extension = path.posix.extname(filename);
  const stem = filename.slice(0, -extension.length);
  let candidate = filename;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${stem}-${suffix++}${extension}`;
  }
  used.add(candidate);
  return candidate;
}

function rebaseLinks(
  markdown: string,
  sourcePath: string,
  destinationDir: string,
  slidePaths: Map<string, string>,
): string {
  function rebase(reference: string): string {
    if (/^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(reference)) return reference;
    const match = /^([^?#]*)([?#].*)?$/.exec(reference);
    if (!match?.[1]) return reference;

    const sourceTarget = path.posix.normalize(
      path.posix.join(path.posix.dirname(sourcePath), match[1]),
    );
    const destination = sourceTarget.startsWith('assets/')
      ? path.posix.join('_assets', sourceTarget.slice('assets/'.length))
      : slidePaths.get(sourceTarget);
    if (!destination) return reference;

    return `${path.posix.relative(destinationDir, destination)}${match[2] ?? ''}`;
  }

  return markdown
    .replace(
      /(\b(?:src|href)\s*=\s*["'])([^"']+)(["'])/gi,
      (_match, before, reference, after) =>
        `${before}${rebase(reference)}${after}`,
    )
    .replace(/(\]\()([^)]+)(\))/g, (_match, before, target, after) => {
      const title = /^(.*?)(\s+"[^"]*")$/.exec(target);
      const reference = title ? title[1] : target;
      return `${before}${rebase(reference)}${title?.[2] ?? ''}${after}`;
    });
}

/** Lets the build add files to a folder and to those in it, and remove them. */
async function makeFoldersWritable(folder: string) {
  const { mode } = await fs.stat(folder);
  await fs.chmod(folder, (mode & 0o7777) | 0o700);
  for (const entry of await fs.readdir(folder, { withFileTypes: true }))
    if (entry.isDirectory())
      await makeFoldersWritable(path.join(folder, entry.name));
}

type LinkCheck = (entryPath: string) => Promise<boolean | FolderStruct>;

/** Copies the media of the pages, as files also where the course has links. */
async function copyAssets(
  inputPath: string,
  assetsSource: string,
  stagingPath: string,
  checkEntry: LinkCheck,
  outside: OutsideLinks,
) {
  let target: string;
  try {
    target = await fs.realpath(assetsSource);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return;
  }
  // The folder can be behind a link, or behind a docs_dir that leaves the course.
  if (!contains(await fs.realpath(inputPath), target)) {
    await outside.needPath(path.relative(inputPath, assetsSource));
    return;
  }
  try {
    await fs.cp(assetsSource, path.join(stagingPath, '_assets'), {
      recursive: true,
      dereference: true,
      filter: async (entryPath) => {
        if ((await checkEntry(entryPath)) === true) return true;
        outside.need(path.relative(inputPath, entryPath));
        return false;
      },
    });
  } finally {
    // The copy of a read only folder is read only too, also when a later file
    // stops the copying.
    await makeFoldersWritable(stagingPath);
  }
}

/**
 * Builds the lessons of a MkDocs site. The check is the one its files were read
 * with. Throws when a page or the media are outside the course folder.
 */
export async function convertFromMkdocs(
  inputPath: string,
  folderStructure: FolderStruct[],
  stagingPath: string,
  checkEntry: LinkCheck,
  outside: OutsideLinks,
): Promise<CourseData> {
  const config = await parseMkdocsConfig(folderStructure, outside);
  const docsDir = config.docs_dir ?? 'docs';
  const docsOutside = await outside.needPath(docsDir);
  const courseTitle = config.site_name ?? 'MKDOCS Course';
  const files = indexFiles(folderStructure);
  const auDirs = new Set<string>();
  const blocks = new Map<string, CourseBlock>();
  const slidePaths = new Map<string, string>();
  const stagedSlides: Array<{
    sourcePath: string;
    destination: string;
    content: string;
  }> = [];

  for (const entry of collectSlides(config.nav!)) {
    const sourcePath = path.posix.normalize(entry.sourcePath);
    const pagePath = path.posix.join(docsDir, sourcePath);
    if (docsOutside || (await outside.needPath(pagePath))) continue;
    const sourceFile = files.get(pagePath);
    if (!sourceFile) {
      console.warn('Could not find slide:', pagePath);
      continue;
    }

    const auName = entry.ancestors.at(-1) ?? courseTitle;
    const blockAncestors = entry.ancestors.slice(0, -1);
    const blockName = blockAncestors.length
      ? blockAncestors.join(' / ')
      : courseTitle;
    const blockKey = JSON.stringify(blockAncestors);
    let block = blocks.get(blockKey);
    if (!block) {
      block = { blockName, aus: [] };
      blocks.set(blockKey, block);
    }

    let au = block.aus.find((item) => item.auName === auName);
    if (!au) {
      au = {
        auName,
        dirPath: uniqueName(auName, auDirs),
        slides: [],
      } as CourseAU;
      block.aus.push(au);
    }

    const usedNames = new Set(
      au.slides.map((slide) => path.posix.basename(slide.filepath)),
    );
    const filename = uniqueFilename(path.posix.basename(sourcePath), usedNames);
    const destination = path.posix.join(au.dirPath, filename);
    const slide: SlideType = {
      filepath: destination,
      slideTitle: entry.title,
      content: '',
    };
    au.slides.push(slide);
    slidePaths.set(sourcePath, destination);
    stagedSlides.push({
      sourcePath,
      destination,
      content: sourceFile.content?.toString() ?? '',
    });
  }

  const courseFile: CourseData = {
    courseId: config.repo_url ?? 'https://ros/mkdocs',
    courseTitle,
    rc5Version: RC5_VERSION,
    blocks: [...blocks.values()],
  };
  const convertedFiles: FolderStruct[] = [
    {
      id: 'RC5.yaml',
      name: 'RC5.yaml',
      isBranch: false,
      content: JSON.stringify(courseFile),
    },
  ];

  for (const slide of stagedSlides) {
    const destinationDir = path.posix.dirname(slide.destination);
    const content = rebaseLinks(
      cleanMkdocs(slide.content, slide.sourcePath),
      slide.sourcePath,
      destinationDir,
      slidePaths,
    );
    const destination = path.join(stagingPath, slide.destination);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, content);
    convertedFiles.push({
      id: slide.destination,
      name: path.posix.basename(slide.destination),
      isBranch: false,
      content,
    });
  }

  if (!docsOutside)
    await copyAssets(
      inputPath,
      path.join(inputPath, docsDir, 'assets'),
      stagingPath,
      checkEntry,
      outside,
    );
  finishLinks(outside);
  await fs.writeFile(
    path.join(stagingPath, 'RC5.yaml'),
    JSON.stringify(courseFile, null, 2),
  );

  const courseData = generateCourseJson(convertedFiles);
  if (!courseData)
    throw new Error('Could not generate course data from MkDocs navigation');
  return courseData;
}
