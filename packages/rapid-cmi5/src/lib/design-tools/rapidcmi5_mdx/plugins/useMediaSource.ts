import { useCallback, useState } from 'react';

export function useMediaSource(directory: string, files: FileList | null) {
  const [src, setSrc] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const missing = !files?.length && !src;

  const resetSource = useCallback((value: string) => {
    setSrc(value);
    setSubmitted(false);
  }, []);

  return {
    src,
    resetSource,
    selectSource(value: string, setName: (name: string) => void) {
      if (!value.trim() || value.startsWith('http')) {
        setSrc(value.trim());
        return;
      }
      setSrc(directory + value);
      setName(value.replace(/\.[^/.]+$/, ''));
    },
    hasSource() {
      setSubmitted(true);
      return !missing;
    },
    sourceError:
      submitted && missing ? 'Choose a file or enter an address.' : undefined,
  };
}
