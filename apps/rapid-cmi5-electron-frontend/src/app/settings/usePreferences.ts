import { useContext, useEffect, useRef, useState } from 'react';
import {
  checkGitAuthor,
  checkSignInSettings,
  type GitUserConfig,
  type Problems,
  type SSOConfig,
} from '@rapid-cmi5/cmi5-build-common';
import {
  saveEditorPreferences,
  useEditorPreferences,
  type EditorPreferences,
} from '@rapid-cmi5/react-editor';
import type { ProductPreference } from '@rapid-cmi5/ui';
import { UserConfigContext } from '../contexts/UserConfigContext';
import { useAppearance } from '../styles/ShellThemeProvider';
import {
  changedAddresses,
  reasonOf,
  signInLabels,
  type ChangedAddress,
} from './settingsChecks';

/** The fields that Apply saves, in the order in which they are shown. */
export type SettingsField = keyof GitUserConfig | keyof SSOConfig;

const fieldOrder: SettingsField[] = [
  'authorName',
  'authorEmail',
  ...(Object.keys(signInLabels) as (keyof SSOConfig)[]),
];

/** What the last Apply did, for the line beside the button. */
export interface ApplyOutcome {
  saved: string[];
  failed: { item: string; reason: string }[];
}

const themeItem = 'Theme';
const authorItem = 'Commit author';
const signInItem = 'Desktop sign-in';

const differs = <T extends object>(draft: Partial<T>, saved: T) =>
  Object.entries(draft).some(
    ([name, value]) => value !== saved[name as keyof T],
  );

/**
 * The choices of the Settings dialog while it is open. The app shows a theme at
 * once, but everything here is saved only by Apply. The preview itself is the
 * draft of the theme, except for one that could not be saved. The app no longer
 * shows that one, and it stays chosen here so that the author can try again.
 */
export function usePreferences(open: boolean) {
  const { preference, previewed, preview, save } = useAppearance();
  const { gitUser, setGitUser, ssoConfig, setSSOConfig } =
    useContext(UserConfigContext);
  const [attempted, setAttempted] = useState<ProductPreference>();
  const appearance = previewed ?? attempted ?? preference;

  // Only what the author changed, so that a value read later still shows.
  const editor = useEditorPreferences();
  const [editorDraft, setEditorDraft] = useState<Partial<EditorPreferences>>(
    {},
  );
  const [authorDraft, setAuthorDraft] = useState<Partial<GitUserConfig>>({});
  const [signInDraft, setSignInDraft] = useState<Partial<SSOConfig>>({});
  const author = { ...gitUser, ...authorDraft };
  const signIn = { ...ssoConfig, ...signInDraft };

  const [problems, setProblems] = useState<
    Problems<GitUserConfig> & Problems<SSOConfig>
  >({});
  const [fieldToFocus, setFieldToFocus] = useState<SettingsField>();
  const [outcome, setOutcome] = useState<ApplyOutcome>();
  const [review, setReview] = useState<ChangedAddress[]>();
  const [saving, setSaving] = useState(false);
  // The state above reaches a second press too late.
  const isWriting = useRef(false);

  // The preview ends with the dialog, whether it was closed or went away.
  useEffect(
    () => (open ? () => preview(undefined) : undefined),
    [open, preview],
  );

  const themeChanged = appearance !== preference;
  const editorChanged = differs(editorDraft, editor);
  const authorChanged = differs(authorDraft, gitUser);
  const signInChanged = differs(signInDraft, ssoConfig);

  const showProblems = (found: typeof problems) => {
    setProblems(found);
    setFieldToFocus(fieldOrder.find((name) => found[name]));
  };

  /** Drops the message at the fields that the author is changing. */
  const forget = (names: string[]) => {
    setProblems((before) =>
      Object.fromEntries(
        Object.entries(before).filter(([name]) => !names.includes(name)),
      ),
    );
  };

  const write = async () => {
    if (isWriting.current) return false;
    isWriting.current = true;
    setSaving(true);
    setOutcome(undefined);
    const result: ApplyOutcome = { saved: [], failed: [] };
    const attempt = async (item: string, run: () => Promise<void>) => {
      try {
        await run();
        result.saved.push(item);
      } catch (error) {
        console.error(`Could not save the setting ${item}:`, error);
        result.failed.push({ item, reason: reasonOf(error) });
      }
    };

    if (themeChanged) {
      setAttempted(appearance);
      if (await save(appearance)) {
        setAttempted(undefined);
        result.saved.push(themeItem);
      } else {
        result.failed.push({
          item: themeItem,
          reason:
            'Your theme could not be saved, so the app looks as it did before. Free up some storage space, then apply it again.',
        });
      }
    }
    if (editorChanged) {
      if (saveEditorPreferences(editorDraft)) {
        setEditorDraft({});
        result.saved.push('Editor preferences');
      } else {
        result.failed.push({
          item: 'Editor preferences',
          reason:
            'Could not save these choices on this device. Check that local storage is available and try again.',
        });
      }
    }
    if (authorChanged) {
      await attempt(authorItem, async () => {
        const checked = checkGitAuthor(author);
        if ('problems' in checked) throw new Error('Check the marked fields.');
        await setGitUser(checked.value);
        setAuthorDraft({});
      });
    }
    if (signInChanged) {
      await attempt(signInItem, async () => {
        const checked = checkSignInSettings(signIn, ssoConfig);
        if ('problems' in checked) throw new Error('Check the marked fields.');
        const answer = await setSSOConfig(checked.value);
        if (!answer.saved) {
          showProblems(answer.problems);
          throw new Error('Check the marked fields.');
        }
        setSignInDraft({});
      });
    }
    setSaving(false);
    isWriting.current = false;
    if (!result.failed.length) return true;
    setOutcome(result);
    return false;
  };

  return {
    editor: { ...editor, ...editorDraft },
    changeEditor: (change: Partial<EditorPreferences>) => {
      setEditorDraft((before) => ({ ...before, ...change }));
      setOutcome(undefined);
    },
    appearance,
    previewAppearance: (next: ProductPreference) => {
      setAttempted(undefined);
      setOutcome(undefined);
      preview(next);
    },
    author,
    changeAuthor: (change: Partial<GitUserConfig>) => {
      setAuthorDraft((before) => ({ ...before, ...change }));
      forget(Object.keys(change));
    },
    signIn,
    changeSignIn: (change: Partial<SSOConfig>) => {
      setSignInDraft((before) => ({ ...before, ...change }));
      // The author confirms only what the review shows.
      setReview(undefined);
      // Which fields may be empty depends on the switch.
      forget(
        'ssoEnabled' in change
          ? Object.keys(signInLabels)
          : Object.keys(change),
      );
    },
    problems,
    /** The field that the author has to look at next. */
    fieldToFocus,
    onFieldFocused: () => setFieldToFocus(undefined),
    // While a choice is written it is still open whether it will be kept, so Apply
    // stays where it is and keeps the focus.
    changed:
      saving || themeChanged || editorChanged || authorChanged || signInChanged,
    /** Whether text that the author entered is not saved yet. */
    textChanged: authorChanged || signInChanged,
    /** Whether the theme on screen is not the chosen one, after a failed save. */
    themeFailed: attempted !== undefined && !saving,
    outcome,
    saving,
    /** The addresses that the author has to confirm before anything is saved. */
    review,
    endReview: () => setReview(undefined),
    confirmReview: async () => {
      setReview(undefined);
      return write();
    },
    /** Saves what changed and says whether the dialog has nothing left to save. */
    apply: async () => {
      const authorCheck = authorChanged && checkGitAuthor(author);
      const signInCheck =
        signInChanged && checkSignInSettings(signIn, ssoConfig);
      const found = {
        ...(authorCheck && 'problems' in authorCheck && authorCheck.problems),
        ...(signInCheck && 'problems' in signInCheck && signInCheck.problems),
      };
      if (Object.values(found).some(Boolean)) {
        setOutcome(undefined);
        showProblems(found);
        return false;
      }
      setProblems({});
      if (signInCheck && 'value' in signInCheck) {
        const addresses = changedAddresses(signInCheck.value, ssoConfig);
        if (addresses.length) {
          setReview(addresses);
          return false;
        }
      }
      return write();
    },
  };
}
