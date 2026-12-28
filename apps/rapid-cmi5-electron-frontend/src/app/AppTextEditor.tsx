import { Editor, loader, type Monaco } from '@monaco-editor/react';
import type { TextEditorProps } from '@rapid-cmi5/ui';
import { useEffect, useState } from 'react';

declare global {
  interface Window {
    require?: {
      config(options: { paths: { vs: string } }): void;
      reset(): void;
      (
        modules: string[],
        loaded: (api: Monaco) => void,
        failed: (error: Error) => void,
      ): void;
    };
  }
}

let loading: Promise<void> | undefined;

function loadEditor() {
  // Both Code Runner fields share the same loader, including during a remount.
  if (loading) return loading;
  const vs = new URL('assets/vs', document.baseURI).href;
  // The editor would start its workers from text, which the content policy of
  // the page refuses.
  window.MonacoEnvironment = {
    getWorkerUrl: () => vs + '/base/worker/workerMain.js',
  };
  const attempt = new Promise<Monaco>((resolve, reject) => {
    const start = () => {
      const amd = window.require;
      if (!amd?.config) {
        reject(new Error('The editor loader did not start.'));
        return;
      }
      amd.config({ paths: { vs } });
      amd(['vs/editor/editor.main'], resolve, (error) => {
        // The loader remembers a failed script until it is reset.
        amd.reset();
        reject(error);
      });
    };
    // The loader script throws when it runs a second time in the same page.
    if (window.require !== undefined) {
      start();
      return;
    }
    const script = document.createElement('script');
    script.src = vs + '/loader.js';
    script.onerror = () => {
      script.remove();
      reject(new Error('The editor loader is unavailable.'));
    };
    script.onload = () => {
      script.remove();
      start();
    };
    document.head.appendChild(script);
  }).then((monaco) => {
    // The installed AMD module exports the API directly.
    if (!monaco?.editor) throw new Error('The editor is unavailable.');
    loader.config({ monaco });
  });
  loading = attempt.catch((error: unknown) => {
    // The next opening of an editor tries again.
    loading = undefined;
    throw error;
  });
  return loading;
}

export function AppTextEditor({ onBlur, ...props }: TextEditorProps) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>(
    'loading',
  );

  useEffect(() => {
    let active = true;
    function finish(result: 'ready' | 'failed') {
      if (!active) return;
      active = false;
      clearTimeout(timeout);
      setStatus(result);
    }
    // A late load must not replace a plain text edit.
    const timeout = setTimeout(() => finish('failed'), 15000);
    loadEditor().then(
      () => finish('ready'),
      () => finish('failed'),
    );
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, []);

  if (status === 'loading')
    return <div role="status">Loading text editor…</div>;
  if (status === 'ready') return <Editor {...props} />;

  return (
    <>
      <div role="alert">The editor could not load. Showing plain text.</div>
      <textarea
        aria-label={props.options?.ariaLabel ?? 'Plain text'}
        style={{ width: '100%', height: props.height, boxSizing: 'border-box' }}
        value={props.value ?? ''}
        readOnly={props.options?.readOnly}
        onChange={(event) => props.onChange?.(event.target.value)}
        onBlur={onBlur}
      />
    </>
  );
}
