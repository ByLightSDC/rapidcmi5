import { blockLayout } from '../../styles/theme/blocks';
import type { Rc5Theme } from '@rapid-cmi5/cmi5-build-common';
import { resolveLessonThemeCSS } from '../../styles/lessonThemeStyles';

export const useLessonThemeStyles = (lessonTheme: Rc5Theme | undefined) => {
  const resolvedThemeCSS = resolveLessonThemeCSS(lessonTheme);
  const blockPadding = resolvedThemeCSS?.blockPadding
    ? resolvedThemeCSS?.blockPadding
    : blockLayout.padding.medium;

  return {
    blockPadding,
    activityAlign: resolvedThemeCSS?.textAlign,
  };
};

export const maxFormWidths = {
  codeRunnerEditor: 1024,
  quizEditor: 800,
  scenarioEditor: 800,
  downloadsEditor: 640,
};
