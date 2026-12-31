import {
  ContentWidthEnum,
  DefaultAlignmentEnum,
  Rc5Theme,
  OuterStyle,
} from '@rapid-cmi5/cmi5-build-common';
import {
  resolveBlockMaxWidth,
  resolveLessonThemeCSS,
  resolveBlockPadding,
} from '../../styles/lessonThemeStyles';

import {
  CSSProperties,
  Dispatch,
  RefObject,
  SetStateAction,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { DIRECTIVE_INNER_BOX_SHADOW } from '../mdx/constants/directiveLayout';
import { darken, lighten, SxProps, Theme, useTheme } from '@mui/material';

import { activityPresentation, linkOnFill } from '../../styles/theme/adapters';
import { useGutterRight } from '../mdx/plugins/shared/useGutterRight';
import { useSignalEffect } from '@preact/signals-react';
import { maxSlideWidth$ } from '../mdx';
import { readOnly$, useCellValue } from '@mdxeditor/editor';

type UseLessonStylesReturn = {
  blockAppearanceOpen: boolean;
  blockPadding: string;
  borderColor: string;
  contentWidthDisplay: ContentWidthEnum | undefined;
  innerSx: SxProps;
  innerActivitySx: SxProps;
  activityTheme: Theme;
  outerSx: SxProps;
  outerStyle?: OuterStyle;
  defaultBackgroundColor: string;
  gutterRef: RefObject<HTMLDivElement>;
  gutterRight: string;
  setBlockAppearanceOpen: Dispatch<SetStateAction<boolean>>;
};

export const useLessonStyles = (
  lessonTheme: Rc5Theme | undefined,
  overrideContentWidthStr?: ContentWidthEnum,
  maxWidth?: number, //FUTURE
  bgColor?: string,
  activityBackgroundColor?: string,
  isPlayback?: boolean,
  isReadonly?: boolean,
): UseLessonStylesReturn => {
  const muiTheme = useTheme();
  const activityAlign =
    lessonTheme?.defaultActivityAlignment || DefaultAlignmentEnum.Center;
  const [blockAppearanceOpen, setBlockAppearanceOpen] = useState(false);
  // useMemo doesnt work with signals, mirror signal with state
  const [maxSlideWidth, setMaxSlideWidth] = useState<number | null>(null);
  const isReadOnly = useCellValue(readOnly$);
  /* Lesson Theme */
  const resolvedThemeCSS = resolveLessonThemeCSS(lessonTheme);
  // The lesson already sizes the whole block. Only an explicit width sizes the card inside it.
  const blockMaxWidth = resolveBlockMaxWidth(overrideContentWidthStr);

  const { gutterRef, gutterRight } = useGutterRight(
    resolvedThemeCSS,
    blockMaxWidth,
  );

  const blockPadding = resolveBlockPadding(resolvedThemeCSS);

  const halfBlockPadding = parseInt(blockPadding, 10) / 2.0;

  const widthOverrideSx: SxProps = blockMaxWidth
    ? {
        maxWidth: blockMaxWidth,
        marginLeft:
          activityAlign === DefaultAlignmentEnum.Center
            ? 'auto'
            : activityAlign === DefaultAlignmentEnum.Left
              ? 0
              : 'auto',
        marginRight:
          activityAlign === DefaultAlignmentEnum.Center
            ? 'auto'
            : activityAlign === DefaultAlignmentEnum.Right
              ? 0
              : 'auto',
      }
    : {};

  const innerSx: SxProps = {
    backgroundColor: bgColor || muiTheme.palette.background.default,
    boxShadow: DIRECTIVE_INNER_BOX_SHADOW,
    ...widthOverrideSx,
  };

  const outerSx: SxProps = {
    paddingTop: halfBlockPadding,
    paddingBottom: halfBlockPadding,
  };

  const outerStyle: OuterStyle | undefined =
    overrideContentWidthStr === undefined
      ? undefined
      : {
          'data-block-override': 'true',
          style: {
            '--block-max-width': blockMaxWidth ?? 'none',
          } as CSSProperties,
        };

  const borderColor = useMemo(() => {
    if (muiTheme.palette.mode === 'dark') {
      return lighten(muiTheme.palette.background.paper, 0.1);
    }
    return darken(muiTheme.palette.background.paper, 0.1);
  }, [muiTheme.palette.mode, muiTheme.palette.background.paper]);

  const { theme: activityTheme, variables } = useMemo(
    () =>
      activityPresentation(
        muiTheme,
        isPlayback ? activityBackgroundColor : undefined,
      ),
    [muiTheme, isPlayback, activityBackgroundColor],
  );

  const innerActivitySx = useMemo(() => {
    const hasOwnFill = isPlayback || isReadOnly;
    return {
      ...innerSx,
      boxShadow: 3,
      borderRadius: 'var(--rc-panel-radius)',
      borderColor: muiTheme.palette.divider,
      padding: hasOwnFill ? 4 : { xs: 1, sm: 4 },
      borderStyle: 'solid',
      borderWidth: 1,
      backgroundColor: hasOwnFill
        ? activityBackgroundColor || 'var(--rc-panel)'
        : 'background.default',
      ...variables,
      ...(hasOwnFill && linkOnFill(activityBackgroundColor)),
    };
  }, [
    muiTheme.palette.divider,
    variables,
    innerSx,
    isPlayback,
    isReadOnly,
    activityBackgroundColor,
  ]);

  useEffect(() => {
    //not sure if this is needed
  }, [overrideContentWidthStr]);

  /**
   * Listen for slide width changed and update internal React state
   */
  useSignalEffect(() => {
    if (maxSlideWidth$.value) {
      setMaxSlideWidth(maxSlideWidth$.value);
    }
  });

  return {
    blockAppearanceOpen,
    blockPadding,
    borderColor,
    contentWidthDisplay: overrideContentWidthStr,
    innerSx,
    innerActivitySx,
    activityTheme,
    outerSx: outerSx,
    outerStyle,
    defaultBackgroundColor: muiTheme.palette.background.default,
    gutterRef,
    gutterRight,
    setBlockAppearanceOpen,
  };
};
