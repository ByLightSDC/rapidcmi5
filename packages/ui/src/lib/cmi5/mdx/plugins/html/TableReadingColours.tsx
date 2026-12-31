import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { GenericHTMLNode } from '@mdxeditor/editor';
import { useTheme } from '@mui/material';
import { useLayoutEffect } from 'react';
import {
  activityPresentation,
  linkOnFill,
} from '../../../../styles/theme/adapters';
import {
  paintedColour,
  useBlockBackground,
} from '../../components/BlockSurface';

/** The player reads saved tables as HTML, including stripes supplied by CSS. */
export function TableReadingColours() {
  const [editor] = useLexicalComposerContext();
  const theme = useTheme();
  const behind = useBlockBackground();
  useLayoutEffect(
    () =>
      editor.registerMutationListener(
        GenericHTMLNode,
        (mutations) => {
          for (const [key, state] of mutations) {
            if (state === 'destroyed') continue;
            const cell = editor.getElementByKey(key);
            if (!(cell instanceof HTMLTableCellElement)) continue;
            const fill = getComputedStyle(cell).backgroundColor;
            if (fill === 'rgba(0, 0, 0, 0)') continue;
            const colour = paintedColour(fill, behind);
            if (!colour) continue;
            const palette = activityPresentation(theme, colour);
            cell.style.color = palette.theme.palette.text.primary;
            for (const [name, value] of Object.entries({
              ...palette.variables,
              ...linkOnFill(colour),
            })) {
              if (name.startsWith('--rc-')) cell.style.setProperty(name, value);
            }
          }
        },
        { skipInitialization: false },
      ),
    [behind, editor, theme],
  );
  return null;
}
