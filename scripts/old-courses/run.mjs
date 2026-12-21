/**
 * Runs inside the sandbox and makes every course of one host.
 * Usage: node run.mjs <host> [course...]
 * Projects stay where the app keeps them. Packages go to /work/packages and
 * the route of each slide goes to /work/result.json.
 */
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
    if (course.neverSaved) continue;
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
        lesson: lesson.name.toLowerCase().replace(/ /g, '-'),
        slide: at + 1,
        form: slide.form,
        route: slide.route,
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
  await attempt(editor, `${course.name} export`, () =>
    session.exportCourse(editor, course.name),
  );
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

await mkdir('/work/packages', { recursive: true });
let session = await openHost(host);
let editor = new Editor(session.page);
if (!existsSync('/work/media')) await writeMedia('/work/media', session.page);

let project;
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
  }
}
await session.close();
await writeFile(
  '/work/result.json',
  JSON.stringify({ projects: session.projects, routes }, null, 2),
);
console.log(`${failures.length} failed`, failures.join(', '));
process.exit(failures.length ? 1 : 0);
