import { useRealm } from '@mdxeditor/editor';
import {
  editorInPlayback$,
  getActivityCache$,
  setActivityCache$,
  setProgress$,
  submitScore$,
} from '../../../mdx/state/vars';
import { fnUrl$ } from '../../../mdx/plugins/footnote/vars';
import { useRef, useEffect } from 'react';
import { useReaderSession } from '../../ReaderSession';

export const RC5PlayerToolbar: React.FC = () => {
  const realm = useRealm();
  const { setProgress, submitScore, getActivityCache, setActivityCache } =
    useReaderSession();
  const marker = useRef<HTMLDivElement>(null);

  useEffect(() => {
    realm.pub(editorInPlayback$, true);
    realm.pub(fnUrl$, '');
    realm.pub(setProgress$, setProgress);
    realm.pub(submitScore$, submitScore);
    realm.pub(getActivityCache$, getActivityCache);
    realm.pub(setActivityCache$, setActivityCache);
  }, [realm, setProgress, submitScore, getActivityCache, setActivityCache]);

  useEffect(() => {
    const toolbar = marker.current?.closest('.mdxeditor-preview-toolbar');
    if (toolbar) {
      toolbar.setAttribute('aria-hidden', 'true');
    }
  }, []);

  return <div ref={marker} />;
};
