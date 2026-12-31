import { expect, test } from './support/test';
import { createFirstCourse, openProject } from './support/project';
import { richText, slidePath, writeFiles } from './support/slides';

test('local media and captions load only from the open project', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/Assets/')) requests.push(request.url());
  });
  await createFirstCourse(page);
  await writeFiles(page, {
    [slidePath(1)]: [
      'Intro',
      '<audio src="./Assets/Audio/talk.mp3" controls="true" data-audio-id="talk" data-caption-src="./Assets/Audio/lines.vtt"></audio>',
      '<video poster="./Assets/Images/map.svg" src="./Assets/Videos/tour.webm" controls="true" data-video-id="tour" data-caption-src="./Assets/Audio/lines.vtt"></video>',
      '<img alt="Map" id="map" src="./Assets/Images/map.svg" />',
      'Outro',
    ].join('\n\n'),
    'first/introduction/Assets/Audio/talk.mp3': 'Audio',
    'first/introduction/Assets/Audio/lines.vtt':
      'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nWelcome',
    'first/introduction/Assets/Videos/tour.webm': 'Video',
    'first/introduction/Assets/Images/map.svg':
      '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"></svg>',
  });
  await openProject(page);
  const slide = richText(page);
  await expect(slide).toContainText('Outro');
  for (const name of ['audio', 'video', 'video track', 'img[alt="Map"]']) {
    await expect(slide.locator(name)).toHaveAttribute('src', /^blob:/);
  }
  await expect(slide.locator('video')).toHaveAttribute('poster', /^blob:/);
  expect(requests).toEqual([]);
});

test('a missing project file leaves the controls and a message', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/Assets/')) requests.push(request.url());
  });
  await createFirstCourse(page);
  await writeFiles(page, {
    [slidePath(1)]:
      '<video src="./Assets/Videos/missing.mp4" controls="true" data-video-id="clip"></video>\n\nOutro',
  });
  await openProject(page);
  const slide = richText(page);
  await expect(slide).toContainText('Outro');
  await expect(slide).toContainText('Video not found.');
  await expect(slide.locator('video')).toBeVisible();
  await expect(slide.locator('video')).not.toHaveAttribute('src', /.+/);
  expect(requests).toEqual([]);
});
