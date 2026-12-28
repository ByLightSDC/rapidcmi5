import { useCellValues } from '@mdxeditor/editor';
import React, { createContext, useEffect, useState } from 'react';
import { imagePreviewHandler$ } from '../image/methods';

/**
 * Quotes context for sharing the layout & resolved image path
 */
export interface IQuotesContext {
  /** Active layout preset identifier. */
  preset: string;
  /** The photo of each quote by its key, as the block holds or last held it. */
  photos?: ReadonlyMap<string, string | undefined>;
  /** Resolved image URL for the avatar, ready for display. */
  imageSource?: string;
}

/**
 * Props for the QuotesContextProvider component.
 */
interface QuotesProviderProps {
  /** React elements that will consume the context. */
  children: React.ReactNode;
  /** Layout preset identifier. */
  preset: string;
  /** Raw avatar path or URL from the mdast node attributes. */
  avatar?: string;
  /** The photo of each quote by its key, as the block holds or last held it. */
  photos?: ReadonlyMap<string, string | undefined>;
}

/**
 * React Context for sharing quotes layout state across nested components.
 *
 * Provides shared access to:
 * - `photos`: The photo of each quote, as the block holds or last held it.
 * - `preset`: The active layout preset identifier.
 * - `imageSource`: The resolved (preview-handled) image URL for the avatar.
 *
 * Initialized with a type assertion to satisfy the expected shape.
 * Must always be used within a corresponding `QuotesContextProvider`.
 */
export const QuotesContext = createContext<IQuotesContext>(
  {} as IQuotesContext,
);

/**
 * Provides quotes-related context to nested components within a quotes container.
 *
 * Resolves the avatar image source via `imagePreviewHandler` (if available) so
 * child components always receive a displayable URL regardless of the storage format.
 *
 * @param children - React elements that will consume the context
 * @param avatar - Raw avatar path or URL from the mdast node attributes
 * @param preset - Layout preset identifier passed down from the container
 * @param photos - The photo of each quote, as the block holds or last held it
 */
export function QuotesContextProvider({
  children,
  avatar,
  preset,
  photos,
}: QuotesProviderProps) {
  const [imagePreviewHandler] = useCellValues(imagePreviewHandler$);
  const [imageSource, setImageSource] = useState<string | undefined>(undefined);

  /**
   * Resolves url => blob when avatar changes
   */
  useEffect(() => {
    if (!avatar || !imagePreviewHandler) {
      setImageSource(avatar || undefined);
      return;
    }
    // The avatar can change again before the image of this one is there.
    let isCurrent = true;
    imagePreviewHandler(avatar)
      .then((source) => {
        if (isCurrent) setImageSource(source);
      })
      .catch((e: unknown) => {
        console.error(e);
      });
    return () => {
      isCurrent = false;
    };
  }, [avatar, imagePreviewHandler]);

  return (
    <QuotesContext.Provider
      value={{
        imageSource,
        preset,
        photos,
      }}
    >
      {children}
    </QuotesContext.Provider>
  );
}
