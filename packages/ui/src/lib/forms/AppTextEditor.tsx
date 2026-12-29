import { Editor, loader, type Monaco } from '@monaco-editor/react';
import type { TextEditorProps } from './MonacoEditor';
import { useEffect, useState } from 'react';

// The installed editor exports its API directly, the public one inside an object.
type LoadedEditor = Monaco | { m: Monaco };

declare global {
  interface Window {
    require?: {
      config(options: {
        paths: { vs: string };
        onError: (error: Error) => void;
      }): void;
      reset(): void;
      (
        modules: string[],
        loaded: (api: LoadedEditor) => void,
        failed: (error: Error) => void,
      ): void;
    };
  }
}

// This is the address that the editor library uses by default. The library would
// run a second loader script in the page, so the player loads these files itself.
const publicEditor = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.54.0/min/vs';

let loading: Promise<void> | undefined;

function requireEditor(vs: string) {
  return new Promise<LoadedEditor>((resolve, reject) => {
    const start = () => {
      const amd = window.require;
      if (!amd?.config) {
        reject(new Error('The editor loader did not start.'));
        return;
      }
      let settled = false;
      const fail = (error: Error) => {
        // The loader keeps this handler for the files that it loads later.
        if (settled) {
          console.error(error);
          return;
        }
        settled = true;
        // The loader remembers a failed script until it is reset.
        amd.reset();
        reject(error);
      };
      // The loader reports a failed style sheet only to onError.
      amd.config({ paths: { vs }, onError: fail });
      amd(
        ['vs/editor/editor.main'],
        (monaco) => {
          settled = true;
          resolve(monaco);
        },
        fail,
      );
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
  }).then((loaded) => {
    const monaco = loaded && 'm' in loaded ? loaded.m : loaded;
    if (!monaco?.editor) throw new Error('The editor is unavailable.');
    loader.config({ monaco });
  });
}

function loadEditor(playerBase?: string) {
  // Both Code Runner fields share the same loader, including during a remount.
  if (loading) return loading;
  const vs = new URL('assets/vs', playerBase ?? document.baseURI).href;
  // The editor would start its workers from text, which the content policy of
  // the app refuses. The player can end up with the public editor, whose workers
  // cannot start from the address of another site.
  if (!playerBase) {
    window.MonacoEnvironment = {
      getWorkerUrl: () => vs + '/base/worker/workerMain.js',
    };
  }
  const own = requireEditor(vs);
  // A replacement player can open a package made without the editor files.
  const attempt = playerBase
    ? own.catch(() => requireEditor(publicEditor))
    : own;
  loading = attempt.catch((error: unknown) => {
    // The scripts of an editor run only once in a page, so a player whose editors
    // both failed keeps showing plain text. The apps try again at the next opening.
    if (!playerBase) loading = undefined;
    throw error;
  });
  return loading;
}

export function AppTextEditor({
  onBlur,
  playerBase,
  ...props
}: TextEditorProps & { playerBase?: string }) {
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
    // A late load must not replace a plain text edit. The player waits for a slow
    // connection, and shows plain text only when both editors have failed.
    const timeout = playerBase
      ? undefined
      : setTimeout(() => finish('failed'), 15000);
    loadEditor(playerBase).then(
      () => finish('ready'),
      () => finish('failed'),
    );
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [playerBase]);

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
