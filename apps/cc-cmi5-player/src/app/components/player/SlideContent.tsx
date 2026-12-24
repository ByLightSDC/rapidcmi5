import { MDXEditor, MDXEditorMethods } from '@mdxeditor/editor';
import { ComponentProps, useEffect, useRef, useState } from 'react';
import { load } from 'js-yaml';
import { PlaybackNotice, SlideMarkdown } from './PlaybackBoundary';

// Check the header before either animation playback or the editor reads it.
// A rejected header must not hide the body or put YAML in an error log.
export function readSlide(content?: string) {
  const start = content?.match(/^---[ \t]*\r?\n/);
  if (!content || !start) return { markdown: content };
  const rest = content.slice(start[0].length);
  const end = rest.match(/^---[ \t]*\r?$/m);
  if (!end?.index) return { markdown: content };
  const body = {
    markdown: rest.slice(end.index + end[0].length),
    invalidHeader: true,
  };
  try {
    const header = rest.slice(0, end.index);
    if (load(header) != null) return { markdown: content };
    const comments = header
      .split('\n')
      .every((line) => !line.trim() || line.trimStart().startsWith('#'));
    return comments ? { markdown: body.markdown } : body;
  } catch {
    return body;
  }
}

type SlideProps = Pick<
  ComponentProps<typeof MDXEditor>,
  'plugins' | 'className'
> & {
  markdown?: string;
  invalidHeader?: boolean;
};

export function SlideContent({
  markdown,
  invalidHeader,
  ...editor
}: SlideProps) {
  const ref = useRef<MDXEditorMethods>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (markdown === undefined) return;
    try {
      ref.current?.setMarkdown(markdown);
      ref.current?.focus();
    } catch {
      setFailed(true);
    }
  }, [markdown]);

  if (markdown === undefined) return <PlaybackNotice reason="content" />;
  if (failed) return <PlaybackNotice reason="markdown" />;
  return (
    <SlideMarkdown.Provider value={markdown}>
      {invalidHeader && <PlaybackNotice reason="header" />}
      <MDXEditor
        {...editor}
        ref={ref}
        markdown=""
        readOnly
        onError={() => setFailed(true)}
      />
    </SlideMarkdown.Provider>
  );
}
