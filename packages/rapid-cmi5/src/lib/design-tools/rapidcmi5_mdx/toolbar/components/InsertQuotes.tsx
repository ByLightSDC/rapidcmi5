import {
  rootEditor$,
  $createDirectiveNode,
  DirectiveNode,
  syntaxExtensions$,
} from '@mdxeditor/editor';

import { $getSelection, $isRangeSelection } from 'lexical';
import type { LexicalEditor } from 'lexical';

import { useCellValue, useCellValues } from '@mdxeditor/gurx';

import FormatQuoteIcon from '@mui/icons-material/FormatQuote';

import { ContainerDirective } from 'mdast-util-directive';

import {
  convertMarkdownToMdast,
  QuotesSettings,
  DEFAULT_QUOTES,
  QuotePreset,
  useToaster,
} from '@rapid-cmi5/ui';
import { MUIButtonWithTooltip } from './MUIButtonWithTooltip';
import { useState } from 'react';

import quoteAuthorPlaceholder from './assets/quoteAuthorPlaceholder.png';
import { useSelectionHelper } from '../../../../hooks/useSelectionHelper';
import { useLessonAssets } from '../../../../state/course/LessonAssetsContext';
import { AuthorError } from '../../../../services/course/authorError';
import { runUpload } from '../../../../services/course/exclusiveSave';

const PLACEHOLDER_AVATAR_FILENAME = 'quoteAuthorPlaceholder.png';

/** Gives the action that asks for a layout and inserts quotes, and its form. */
export const useInsertQuotes = () => {
  const editor = useCellValue(rootEditor$) as LexicalEditor | null;
  const [syntaxExtensions] = useCellValues(syntaxExtensions$);
  const selectionHelper = useSelectionHelper();
  const [isConfiguring, setIsConfiguring] = useState(false);
  const displayToaster = useToaster();
  const { getAsset, uploadAsset } = useLessonAssets();

  /**
   * Inserts default Quotes at the current selection
   * If it is NOT empty, nothing is inserted
   */
  const insertAtSelection = (preset: string, avatar?: string) => {
    if (!editor) return;

    // Re-focus the editor so Lexical restores its last known selection,
    // then run the insert inside that callback.
    editor.focus(() => {
      editor.update(() => {
        let selection = $getSelection();
        if (!$isRangeSelection(selection) || !selection.isCollapsed()) return;
        selection = selectionHelper.getInsertSelection(selection);

        // create child quotes content
        const theChildMDast = convertMarkdownToMdast(
          DEFAULT_QUOTES,
          syntaxExtensions,
        );
        // set avatar based on current settings
        let quoteContent = theChildMDast.children[0] as ContainerDirective;
        if (avatar) {
          quoteContent = {
            ...quoteContent,
            attributes: { ...quoteContent.attributes, avatar },
          };
        }

        // create quotes node
        const mdastQuotes: ContainerDirective = {
          type: 'containerDirective',
          name: 'quotes',
          attributes: {
            preset,
            style: 'margin: 4px;',
          },
          children: [quoteContent],
        };

        const quotesNode = $createDirectiveNode(mdastQuotes) as DirectiveNode;
        selection.insertNodes([quotesNode]);
      });
    });
  };

  const handleCancel = () => {
    setIsConfiguring(false);
  };

  /**
   * Saves changes by inserting new node and removing original.
   */
  const handleSelect = async (preset: QuotePreset, avatar: string) => {
    try {
      let finalAvatar =
        avatar || (await getAsset('image', PLACEHOLDER_AVATAR_FILENAME));
      // Upload the default avatar if none was supplied.
      if (!finalAvatar) {
        finalAvatar = await runUpload(async () => {
          const res = await fetch(quoteAuthorPlaceholder);
          // The body of a failed answer is an error page and not the picture.
          if (!res.ok) {
            throw new Error(`The avatar download failed with ${res.status}`);
          }
          // A server can also answer a missing file with a page and status 200.
          // The desktop app reads the picture from a file: address, which
          // Electron answers with the type image/png.
          const contentType = res.headers.get('content-type') ?? '';
          if (!/^image\/[\w.+-]+/i.test(contentType)) {
            throw new Error('The avatar download is not a picture');
          }
          return uploadAsset(
            'image',
            PLACEHOLDER_AVATAR_FILENAME,
            new Uint8Array(await res.arrayBuffer()),
          );
        });
      }
      insertAtSelection(preset.id, finalAvatar);
      setIsConfiguring(false);
    } catch (error) {
      console.error('Failed to insert quotes', error);
      displayToaster({
        message: `Failed to insert quotes. ${error instanceof AuthorError ? error.message : 'Please try again.'}`,
        severity: 'error',
      });
    }
  };

  /**
   * Set flag for configuring layout
   * @returns
   */
  const selectLayout = () => {
    if (!editor) return;

    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection) || !selection.isCollapsed()) {
        setIsConfiguring(false);
        return;
      }
    });

    setIsConfiguring(true);
  };

  const form = isConfiguring && (
    <QuotesSettings handleCancel={handleCancel} handleSubmit={handleSelect} />
  );

  return { selectLayout, form };
};

/**
 * A toolbar button component that inserts a quotes into the editor.
 * @component
 * @returns A button with a tooltip labeled "Quotes" and a quote icon.
 */
export const InsertQuotes = () => {
  const { selectLayout, form } = useInsertQuotes();

  return (
    <>
      <MUIButtonWithTooltip
        title="Insert Quotes"
        aria-label="insert-quotes"
        onClick={() => {
          selectLayout();
        }}
      >
        <FormatQuoteIcon fontSize="small" />
      </MUIButtonWithTooltip>
      {form}
    </>
  );
};
