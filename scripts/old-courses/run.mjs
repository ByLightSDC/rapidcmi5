/**
 * Runs inside the sandbox and makes every course of one host.
 * Usage: node run.mjs <host> [course...]
 * Projects stay where the app keeps them. Packages go to /work/packages and
 * the route of each slide goes to /work/result.json.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { coursesFor } from './courses.mjs';
import { Editor } from './editor.mjs';
import { forms } from './forms.mjs';
import { openHost } from './hosts.mjs';
import { writeMedia } from './media.mjs';

const [host, ...only] = process.argv.slice(2);
const courses = coursesFor(host).filter(
  ({ name }) => !only.length || only.includes(name),
);
const routes = {};
const failures = [];

/** Runs one step. A failure is noted, so that one run shows all of them. */
async function attempt(editor, name, work) {
  const start = Date.now();
  try {
    await work();
    console.log(`ok   ${name} ${Date.now() - start} ms`);
  } catch (error) {
    failures.push(name);
    console.log(
      `FAIL ${name}: ${error.message.split('\n').slice(0, 4).join(' ')}`,
    );
    await editor.page.screenshot({
      path: `/work/failed-${name.replace(/\W+/g, '-')}.png`,
    });
    await editor.recover();
  }
}

async function writeSlide(editor, { form, route, text }) {
  if (form) {
    await editor.startSlide(`Form ${form}`);
    await forms[form](editor);
    await editor.page.waitForTimeout(300);
    return;
  }
  await editor.writeSource(text);
  if (route === 'source') {
    // A later slide can only be added from the rich view, which must not
    // change this slide, so nothing is typed there.
    await editor.page.waitForTimeout(400);
    return;
  }
  await editor.showRich();
  await editor.touch();
}

async function writeCourse(editor, course) {
  const written = (routes[course.name] = []);
  for (const [index, lesson] of course.lessons.entries()) {
    if (index === 0) {
      await editor.createCourse(course.name, lesson.name);
    } else {
      await editor.addLesson(lesson.name);
      await editor.settled();
    }
    if (course.neverSaved) {
      // The editor writes the first slide when it makes the course.
      written.push({ lesson: slug(lesson.name), slide: 1, route: 'initial' });
      continue;
    }
    if (lesson.images) {
      await attempt(editor, `${course.name}/${lesson.name} images`, () =>
        editor.uploadImages(lesson.images),
      );
    }
    for (const [at, slide] of lesson.slides.entries()) {
      const name = `${course.name}/${lesson.name}/${at + 1}`;
      await attempt(editor, `${name} ${slide.form ?? ''}`, async () => {
        if (at) await editor.addSlide();
        await writeSlide(editor, slide);
      });
      written.push({
        lesson: slug(lesson.name),
        slide: at + 1,
        form: slide.form,
        route: slide.route,
        ...(slide.route === 'source' && { text: slide.text }),
      });
    }
    if (lesson.look) {
      await attempt(editor, `${course.name} look`, () =>
        editor.setAppearance(lesson.look),
      );
    }
    if (lesson.moveOn) {
      await attempt(editor, `${course.name} move on`, () =>
        editor.setMoveOn(lesson.moveOn),
      );
    }
  }
  if (course.neverSaved) return;
  await attempt(editor, `${course.name} save`, () => editor.save());
  // A course whose files change after this is exported after the last save.
  if (!course.windowsLines) await exportCourse(course);
}

async function exportCourse(course) {
  await attempt(editor, `${course.name} export`, () =>
    session.exportCourse(editor, course.name),
  );
}

/** The SHA-256 of every file in a folder, by its path in the folder. */
async function hashes(folder) {
  const result = {};
  for (const name of (await readdir(folder, { recursive: true })).sort()) {
    const data = await readFile(join(folder, name)).catch(() => undefined);
    if (data) result[name] = createHash('sha256').update(data).digest('hex');
  }
  return result;
}

/** Gives every slide of a project Windows line endings, like Git can. */
async function useWindowsLines(folder) {
  const names = await readdir(folder, { recursive: true });
  for (const name of names.filter((file) => /\.(md|yaml)$/.test(file))) {
    const path = join(folder, name);
    const text = await readFile(path, 'utf8');
    await writeFile(path, text.replace(/\r?\n/g, '\r\n'));
  }
}

const slug = (name) => name.toLowerCase().replace(/ /g, '-');
const packages = {};

await mkdir('/work/packages', { recursive: true });
let session = await openHost(host);
let editor = new Editor(session.page);
if (!existsSync('/work/media')) await writeMedia('/work/media', session.page);

let project;
try {
  for (const course of courses) {
    if (course.project !== project) {
      if (project) await editor.leaveProject();
      await editor.createProject(course.project);
      project = course.project;
    }
    await writeCourse(editor, course);
    if (course.windowsLines) {
      await session.close();
      await useWindowsLines(join(session.projects, project));
      session = await openHost(host);
      editor = new Editor(session.page);
      await editor.openRecentProject();
      await attempt(editor, `${course.name} edit again`, async () => {
        await editor.openSlide('Slide 2');
        await editor.touch();
        await editor.save();
      });
      const folder = join(session.projects, project, course.name);
      const before = await hashes(folder);
      await exportCourse(course);
      const after = await hashes(folder);
      const changed = Object.keys({ ...before, ...after }).filter(
        (name) => before[name] !== after[name],
      );
      // When the export rewrites the project, the package was built from the
      // files as they were before, so the comparison of two runs leaves it out.
      packages[course.name] = changed.length
        ? `pre-conversion: exported after the last save, and the export changed ${changed.join(', ')}`
        : 'exported after the last save, which left the project unchanged';
      for (const entry of routes[course.name]) {
        const text = await readFile(
          join(folder, entry.lesson, `slide-${entry.slide}.md`),
          'utf8',
        );
        entry.lineEndings = text.includes('\r\n')
          ? 'CRLF, written by the generator after the save'
          : 'LF, written again by the editor after the change to CRLF';
      }
    }
  }
} finally {
  // The app or the browser is closed even when a step outside an attempt
  // failed, so that no window is left behind.
  await session.close();
}
await writeFile(
  '/work/result.json',
  JSON.stringify({ projects: session.projects, routes, packages }, null, 2),
);
console.log(`${failures.length} failed`, failures.join(', '));
process.exit(failures.length ? 1 : 0);
