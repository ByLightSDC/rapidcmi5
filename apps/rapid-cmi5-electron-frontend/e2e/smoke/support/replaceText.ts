import { Page } from '@playwright/test';

type Result = { status: string; text?: string; reason?: string };

/**
 * Calls the slide functions that the app offers to its tools. No control of the
 * app uses them, so they are read from the context around the editor.
 */
const callSlide = (
  page: Page,
  name: string,
  text?: string,
  isStored?: boolean,
) =>
  page.evaluate(
    ([name, text, isStored]) => {
      const element = document.querySelector('.mdxeditor') ?? {};
      const key = Object.keys(element).find((name) =>
        name.startsWith('__reactFiber$'),
      );
      let fiber = key && Reflect.get(element, key);
      while (fiber && !fiber.memoizedProps?.value?.replaceSlideText) {
        fiber = fiber.return;
      }
      if (!fiber) throw new Error('The page shows no slide editor.');
      return fiber.memoizedProps.value[name](text, isStored);
    },
    [name, text ?? '', isStored] as const,
  );

export const settleFields = (page: Page): Promise<Result> =>
  callSlide(page, 'settleSlideFields');
export const replaceText = (page: Page, text: string): Promise<Result> =>
  callSlide(page, 'replaceSlideText', text);
/** Tells what replaceText would answer, and changes nothing. */
export const checkText = (page: Page, text: string): Promise<Result> =>
  callSlide(page, 'checkSlideText', text);
/** Puts an earlier text of the slide in again, as Take back on the card does. */
export const takeBack = (page: Page, text: string): Promise<Result> =>
  callSlide(page, 'replaceSlideText', text, true);
/** The text of the open slide, as a save would write it. */
export const slideText = (page: Page): Promise<string | undefined> =>
  callSlide(page, 'getMarkdownData');
/** Whether the lesson has a team exercise for the forms of its other slides. */
export const hasTeamScenario = (page: Page) =>
  page.evaluate(() => {
    const element = document.querySelector('.mdxeditor') ?? {};
    const key = Object.keys(element).find((name) =>
      name.startsWith('__reactFiber$'),
    );
    let fiber = key && Reflect.get(element, key);
    while (fiber && !fiber.memoizedProps?.store) fiber = fiber.return;
    if (!fiber) throw new Error('The page shows no slide editor.');
    const { courseBuilder } = fiber.memoizedProps.store.getState();
    return Boolean(courseBuilder.teamScenario);
  });

/** Asks for two new texts at once, and gives both answers. */
export const replaceTogether = (
  page: Page,
  texts: [string, string],
): Promise<Result[]> =>
  page.evaluate((texts) => {
    const element = document.querySelector('.mdxeditor') ?? {};
    const key = Object.keys(element).find((name) =>
      name.startsWith('__reactFiber$'),
    );
    let fiber = key && Reflect.get(element, key);
    while (fiber && !fiber.memoizedProps?.value?.replaceSlideText) {
      fiber = fiber.return;
    }
    if (!fiber) throw new Error('The page shows no slide editor.');
    const { replaceSlideText } = fiber.memoizedProps.value;
    return Promise.all(texts.map((text) => replaceSlideText(text)));
  }, texts);

/** Opens another slide without a click while a new text still loads. */
export const replaceAndLeave = (
  page: Page,
  text: string,
  slideIndex: number,
): Promise<Result> =>
  page.evaluate(
    ([text, slideIndex]) => {
      const element = document.querySelector('.mdxeditor') ?? {};
      const key = Object.keys(element).find((name) =>
        name.startsWith('__reactFiber$'),
      );
      let fiber = key && Reflect.get(element, key);
      let context;
      while (fiber && !fiber.memoizedProps?.store) {
        const { value } = fiber.memoizedProps ?? {};
        if (value?.replaceSlideText) context = value;
        fiber = fiber.return;
      }
      if (!fiber || !context) throw new Error('The page shows no editor.');
      const result = context.replaceSlideText(text);
      context.saveSlide();
      fiber.memoizedProps.store.dispatch({
        type: 'courseBuilder/navigateSlide',
        payload: slideIndex,
      });
      return result;
    },
    [text, slideIndex] as const,
  );
