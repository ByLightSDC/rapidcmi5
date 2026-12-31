import type JSZip from 'jszip';
import {
  isSlideAddress,
  ThemeSchema,
  type Rc5Theme,
} from '@rapid-cmi5/cmi5-build-common';
import { join } from 'path-browserify';
import { staysInCourse } from '../../services/course/coursePaths';
import { mediaType } from '../../design-tools/rapidcmi5_mdx/editors/mediaType';

export function previewAssets(
  course: string | undefined,
  folder: string,
  read: (path: string, type: string) => Promise<Blob | MediaSource | null>,
) {
  const files = new Map<string, Promise<string>>();
  const addresses = new Set<string>();
  let active = true;
  const load = async (path: string) => {
    try {
      const file = await read(path, mediaType(path));
      if (!active || !file) return '';
      const url = URL.createObjectURL(file);
      addresses.add(url);
      return url;
    } catch {
      return '';
    }
  };
  const resolve = async (source: string) => {
    if (!active || !isSlideAddress(source, 'media')) return '';
    if (
      /^\.\/assets\/bylight\/RapidCMI5_Wordmark_(?:Light|Dark)\.svg$/.test(
        source,
      )
    )
      return source;
    if (/^(?:https?:|data:)/i.test(source)) return source;
    if (course === undefined) return '';
    let local: string;
    try {
      local = decodeURIComponent(source.split(/[?#]/, 1)[0]);
    } catch {
      return '';
    }
    if (!local || local.startsWith('/') || /[\\:\0]/.test(local)) return '';
    const path = join(folder, local);
    if (!staysInCourse(course, path)) return '';
    const existing = files.get(path);
    if (existing) return existing;
    const file = load(path);
    files.set(path, file);
    return file;
  };
  /** Opens or saves a file that a link names, or tells the author why it cannot. */
  const openFile = async (source: string, save: boolean) => {
    const name = source.split(/[?#]/, 1)[0].split('/').at(-1) ?? '';
    const type = mediaType(name);
    // Only the published lesson has a place of its own for these files.
    if (/\.(?:x?html?|svg|xml)$/i.test(name))
      return 'This file opens only in the published lesson.';
    const url = await resolve(source);
    if (!active) return undefined;
    if (!url) return 'The file of this link is not in the course.';
    const link = document.createElement('a');
    link.href = url;
    // The desktop app opens no second window.
    if (save || window.fsApi || type === 'application/octet-stream')
      link.download = decodeURIComponent(name);
    else {
      link.target = '_blank';
      link.rel = 'noopener';
    }
    link.click();
    return undefined;
  };
  return {
    resolve,
    openFile,
    release() {
      active = false;
      addresses.forEach((url) => URL.revokeObjectURL(url));
      addresses.clear();
      files.clear();
    },
  };
}

export function configuredTheme(settings: unknown): Rc5Theme | undefined {
  if (
    !settings ||
    typeof settings !== 'object' ||
    !('locations' in settings) ||
    !Array.isArray(settings.locations)
  )
    return;
  const deployment = settings.locations.find(
    (place) => place?.name === 'default',
  );
  const theme = ThemeSchema.safeParse(deployment?.config?.THEME);
  return theme.success ? theme.data : undefined;
}

/** Deployment artwork ships beside the player, outside the lesson folder. */
export async function packagedTheme(archive: JSZip) {
  const config = await archive.file('cfg.json')?.async('string');
  const theme = config ? configuredTheme(JSON.parse(config)) : undefined;
  if (!theme?.logo) return theme;
  for (const logo of [theme.logo.light, theme.logo.dark]) {
    const path = logo.relativePath;
    if (!path?.startsWith('./assets/')) continue;
    const mime = mediaType(path);
    if (!mime.startsWith('image/')) continue;
    const data = await archive.file(path.slice(2))?.async('base64');
    if (data) logo.relativePath = 'data:' + mime + ';base64,' + data;
  }
  return theme;
}
