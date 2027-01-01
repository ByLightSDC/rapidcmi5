import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useStore } from 'react-redux';
import { storeBlocks, type SlideType } from '@rapid-cmi5/cmi5-build-common';

import { differsOnlyInTargetKeys } from '../design-tools/rapidcmi5_mdx/plugins/animation/utils/animationComparison';
import { AuthorError } from '../services/course/authorError';
import { slideChangedMessage } from '../services/course/messages';
import { canTouchFile } from '../services/storage/archivePaths';
import { RC5Context } from '../state/course/RC5Context';
import {
  courseRevision,
  endedFileChanges,
  fileChanges,
  isDisplayDirty,
  openSlide,
} from '../state/store/courseBuilderReducer';
import type { RootState } from '../state/store/store';
import type { SuggestedEdit } from './hostOptions';
import { openPlace } from './openCourse';

/** What became of the last edit that the assistant suggested. */
type SuggestionOutcome =
  | 'waiting'
  | 'applied'
  | 'undone'
  | 'declined'
  | 'stale';

/** How often an open card is compared with the slide, in milliseconds. */
const checkInterval = 500;
/** How long a text is on the card before a press can be meant for it. */
const readingTime = 1000;

const readFirstMessage =
  'Read the slide first, and suggest the edit with the revision of that read. Each revision works for one suggestion.';
const applyingMessage =
  'The author is applying an earlier suggestion. Read the slide again in a moment.';
const emptyMessage = 'The suggested text is empty.';
const keepPartsMessage =
  'A part that the slide had before in another form stays in that form, or goes. Only the text inside it can change.';
const notShownMessage =
  'The editor could not show this slide, so no edit can be suggested for it. This is the text that the course holds. What the author typed or applied just before may be missing. Tell the author what to correct. The author corrects and saves the file of the slide in Project Files, and then returns to the Visual Designer to start the editor again.';
const failedMessage = 'The slide could not be changed. Try again.';
const nothingChangesMessage =
  'The editor writes this text as it was. Nothing changed.';
const otherSpellingMessage =
  'The editor would now write this text in another way. Check the lines again.';
const otherResultMessage =
  'The editor wrote a part of the text in another way than shown. Check the slide.';
const editedMessage =
  'This slide changed after you applied the edit, so it can no longer be taken back here.';
const notRestoredMessage =
  'The editor wrote the earlier text in another way. Check the slide.';

/** Tells a slide apart from every other one, also in another course or project. */
export const slideKeyOf = (
  source: RootState['courseBuilder']['courseSource'],
  slide: Pick<SlideType, 'filepath' | 'slideTitle'> | undefined,
) =>
  JSON.stringify([
    source?.repoPath,
    source?.basePath,
    slide?.filepath ?? slide?.slideTitle,
  ]);

/** The slide that an edit is for, by its place in the open course. */
const placeOf = (state: RootState) => {
  const { courseBuilder } = state;
  const { currentBlockIndex, currentAuIndex, currentSlideIndex } =
    courseBuilder;
  const slide = openSlide({ courseBuilder });
  return {
    // The store gets a new object whenever a course is opened or read again.
    source: courseBuilder.courseSource,
    revision: courseRevision(state),
    fileChanges: fileChanges(state),
    endedFileChanges: endedFileChanges(state).length,
    block: currentBlockIndex,
    lesson: currentAuIndex,
    slide: currentSlideIndex,
    filepath: slide?.filepath,
    title: slide?.slideTitle ?? '',
    key: slideKeyOf(courseBuilder.courseSource, slide),
  };
};
type Place = ReturnType<typeof placeOf> & {
  /** A new slide can have the place, name and text of a deleted one. */
  isGone?: true;
};

/** Tells whether the author is at a place, could go back to it, or never can. */
const whereIs = (place: Place, state: RootState) => {
  const now = placeOf(state);
  if (
    place.isGone ||
    place.source !== now.source ||
    place.revision !== now.revision ||
    place.fileChanges !== now.fileChanges ||
    // A change that ran during the read can have given the slide another text.
    endedFileChanges(state)
      .slice(place.endedFileChanges)
      .some((path) => canTouchFile(path, place.filepath))
  ) {
    return 'gone';
  }
  const slide =
    state.courseBuilder.courseData.blocks[place.block]?.aus[place.lesson]
      ?.slides[place.slide];
  if (slide?.filepath !== place.filepath || slide?.slideTitle !== place.title) {
    return 'gone';
  }
  return now.block === place.block &&
    now.lesson === place.lesson &&
    now.slide === place.slide
    ? 'open'
    : 'elsewhere';
};

const madeId =
  / (?:id|data-audio-id|data-video-id)="((?:\d+-)?[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})"/g;

/** Leaves out the ids that the editor gave to the pictures, sounds and videos. */
const withoutMadeIds = (written: string, given: string) =>
  written.replace(madeId, (attribute, id) =>
    given.includes(id) ? attribute : '',
  );

type Card = Omit<
  SuggestedEdit,
  'place' | 'slideKey' | 'apply' | 'undo' | 'close'
> & {
  place: Place;
  /** The suggested text as the assistant wrote it. */
  given: string;
  /** The text right after the edit, until something else changes the slide. */
  applied?: string;
};

/**
 * Lets the assistant read the open slide and suggest an edit for it. Only the
 * author applies an edit, with a control of the host. An edit belongs to the
 * exact text that was read, so any change of the slide in between refuses it.
 * @param listener Gets the edit to show. Without it every edit is refused.
 */
export function useSuggestedEdit(
  listener: ((edit: SuggestedEdit | null) => void) | undefined,
) {
  const store = useStore<RootState>();
  const slideContext = useContext(RC5Context);
  // An edit waits for the fields of the slide, and has to go on with the newest.
  const latest = useRef(slideContext);
  useLayoutEffect(() => {
    latest.current = slideContext;
  });

  const lastRead = useRef<{
    revision: string;
    place: Place;
    text: string;
  } | null>(null);
  const outcome = useRef<SuggestionOutcome | undefined>(undefined);
  const cardRef = useRef<Card | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const isBusy = useRef(false);

  const show = useCallback((next: Card | null) => {
    cardRef.current = next;
    setCard(next);
  }, []);
  /** Changes the card with this ID, if it is still the one that is shown. */
  const amend = useCallback(
    (id: string, changes: Partial<Card>) => {
      const now = cardRef.current;
      if (now?.id === id) show({ ...now, ...changes });
    },
    [show],
  );
  const finish = useCallback(
    (result: SuggestionOutcome) => {
      outcome.current = result;
      show(null);
    },
    [show],
  );

  // A slide can be deleted and made again, and a save can be followed by an
  // edit, before the next comparison. So both are noted as they happen.
  useEffect(
    () =>
      store.subscribe(() => {
        const state = store.getState();
        const now = cardRef.current;
        for (const place of [lastRead.current?.place, now?.place]) {
          if (place && whereIs(place, state) === 'gone') place.isGone = true;
        }
        if (now?.isUnsaved && !isDisplayDirty(state)) {
          show({ ...now, isUnsaved: false });
        }
      }),
    [show, store],
  );

  /** The text of the place, while the editor shows it. */
  const textAt = useCallback(
    (place: Place) =>
      whereIs(place, store.getState()) === 'open'
        ? latest.current.getMarkdownData()
        : undefined,
    [store],
  );

  /** The texts to compare, which both have the spelling of the open view. */
  const comparedOf = useCallback(
    (before: string, after: string, given: string) => ({
      before: withoutMadeIds(
        latest.current.spellSlideText(before) ?? before,
        before,
      ),
      after: withoutMadeIds(after, given),
    }),
    [],
  );

  /** Brings the card in line with the slide. */
  const check = useCallback(() => {
    const now = cardRef.current;
    if (!now || isBusy.current) return;
    const isGone = whereIs(now.place, store.getState()) === 'gone';
    const text = textAt(now.place);
    let next: Card;
    if (now.state !== 'applied') {
      const hasChanged = text !== undefined && text !== now.before;
      const isAway = text === undefined;
      const state =
        isGone || hasChanged ? 'stale' : isAway ? 'elsewhere' : 'waiting';
      outcome.current = state === 'stale' ? 'stale' : 'waiting';
      const problem = state === now.state ? now.problem : undefined;
      next = { ...now, state, problem };
    } else {
      if (isGone) return show(null);
      if (text === now.before) return finish('undone');
      const canUndo = now.applied !== undefined && text !== undefined;
      // It stays that way when the author undoes the change, because taking the
      // edit back would end the Redo of what the author did.
      if (canUndo && text !== now.applied) {
        const problem = editedMessage;
        return show({ ...now, applied: undefined, canUndo: false, problem });
      }
      next = { ...now, canUndo };
    }
    const hasNews = next.state !== now.state || next.canUndo !== now.canUndo;
    if (hasNews) show(next);
  }, [finish, show, store, textAt]);

  const hasCard = card !== null;
  useEffect(() => {
    if (!hasCard) return undefined;
    const timer = setInterval(check, checkInterval);
    return () => clearInterval(timer);
  }, [check, hasCard]);

  // A press cannot mean a text yet that the author has not had time to see.
  const unreadId = card?.canApply === false ? card.id : undefined;
  useEffect(() => {
    if (unreadId === undefined) return undefined;
    const timer = setTimeout(
      () => amend(unreadId, { canApply: true }),
      readingTime,
    );
    return () => clearTimeout(timer);
  }, [amend, unreadId]);

  /**
   * Puts a text into the slide of the card if the slide still has the expected
   * one. Nothing waits between that comparison and the change.
   * @param isStored Whether the slide had exactly this text before.
   * @returns Whether the slide changed, and its text if that is certain.
   */
  const replace = useCallback(
    async (now: Card, expected: string, text: string, isStored: boolean) => {
      isBusy.current = true;
      try {
        const settled = await latest.current.settleSlideFields();
        if (settled.status === 'refused') {
          amend(now.id, { problem: settled.reason });
          return undefined;
        }
        if (textAt(now.place) !== expected) return undefined;
        // The other view of the editor can write the text in another way.
        const planned = isStored
          ? undefined
          : latest.current.checkSlideText(text);
        if (planned?.status === 'ready' && planned.text !== text) {
          const id = crypto.randomUUID();
          const problem = otherSpellingMessage;
          const after = planned.text;
          const compared = comparedOf(now.before, after, now.given);
          show({ ...now, id, after, compared, problem, canApply: false });
          return undefined;
        }
        const result = await latest.current.replaceSlideText(text, isStored);
        if (result.status === 'refused') {
          amend(now.id, { problem: result.reason });
          return undefined;
        }
        // The author can be on another slide by now, and the answer can then
        // have the text of that one.
        const textNow = textAt(now.place);
        const isCertain =
          result.status === 'unchanged' || result.text === textNow;
        return { text: isCertain ? textNow : undefined };
      } catch (error) {
        console.error('A suggested edit could not be applied.', error);
        amend(now.id, { problem: failedMessage });
        return undefined;
      } finally {
        isBusy.current = false;
      }
    },
    [amend, comparedOf, show, textAt],
  );

  /** The card that a pressed button belongs to, unless it is busy or replaced. */
  const cardOf = (id: string) =>
    !isBusy.current && cardRef.current?.id === id ? cardRef.current : null;

  const apply = useCallback(
    async (id: string) => {
      const now = cardOf(id);
      if (now?.state !== 'waiting' || !now.canApply) return;
      const applied = await replace(now, now.before, now.after, false);
      if (applied?.text === now.before) {
        amend(now.id, { problem: nothingChangesMessage });
      } else if (applied) {
        outcome.current = 'applied';
        // A text that the editor cannot read could not be put in again.
        const isRestorable =
          latest.current.checkSlideText(now.before).status !== 'refused';
        amend(now.id, {
          state: 'applied',
          applied: isRestorable ? applied.text : undefined,
          problem:
            // The editor finds the targets of the animations by itself.
            applied.text === undefined ||
            differsOnlyInTargetKeys(applied.text, now.after)
              ? undefined
              : otherResultMessage,
          isUnsaved: isDisplayDirty(store.getState()),
          canUndo: isRestorable && applied.text !== undefined,
        });
      }
      check();
    },
    [amend, check, replace, store],
  );

  const undo = useCallback(
    async (id: string) => {
      const now = cardOf(id);
      if (now?.applied === undefined || !now.canUndo) return;
      const earlier = await replace(now, now.applied, now.before, true);
      if (earlier && earlier.text !== now.before) {
        const problem = notRestoredMessage;
        amend(now.id, { applied: undefined, canUndo: false, problem });
      }
      check();
    },
    [amend, check, replace],
  );

  const close = useCallback(
    (id: string) => {
      const now = cardOf(id);
      if (!now) return;
      if (now.state === 'waiting' || now.state === 'elsewhere') {
        finish('declined');
      } else {
        show(null);
      }
    },
    [finish, show],
  );

  const edit = useMemo<SuggestedEdit | null>(() => {
    if (!card) return null;
    const { place, given: _given, applied: _applied, ...shown } = card;
    const { block, lesson, slide } = place;
    return {
      ...shown,
      place: { block, lesson, slide },
      slideKey: place.key,
      apply: () => apply(card.id),
      undo: () => undo(card.id),
      close: () => close(card.id),
    };
  }, [apply, card, close, undo]);

  useEffect(() => {
    listener?.(edit);
  }, [edit, listener]);
  useEffect(() => () => listener?.(null), [listener]);

  /** Collects what the author typed and gives the open slide. */
  const readSlide = async () => {
    const settled = await latest.current.settleSlideFields();
    // Without a slide, the caller says why there is none.
    const text = latest.current.getMarkdownData();
    if (text !== undefined && settled.status === 'refused') {
      throw new AuthorError(settled.reason);
    }
    return text;
  };

  /**
   * Gives the open slide with a new revision, or nothing without a slide. When
   * the editor has crashed, it gives the text that the course holds, without a
   * revision, because no edit can be suggested for it.
   */
  const read = async () => {
    const text = await readSlide();
    const state = store.getState();
    const place = placeOf(state);
    let slide;
    if (text !== undefined) {
      const revision = crypto.randomUUID();
      lastRead.current = { revision, place, text };
      slide = { markdown: text, revision };
    } else {
      const stored = latest.current.hasEditorCrashed()
        ? openSlide(state)?.content
        : undefined;
      if (typeof stored !== 'string') return undefined;
      slide = { markdown: stored, problem: notShownMessage };
    }
    check();
    const { courseData } = state.courseBuilder;
    return {
      ...slide,
      target: {
        course: courseData.courseTitle,
        lesson: courseData.blocks[place.block]?.aus[place.lesson]?.auName ?? '',
        slide: place.title,
        place: openPlace(state.courseBuilder),
      },
      lastSuggestion: outcome.current,
    };
  };

  /**
   * Shows an edit to the author. It changes nothing in the slide.
   * @returns Nothing without a slide.
   */
  const suggest = async (written: string, revision: string | undefined) => {
    if (!listener) {
      throw new AuthorError('This app cannot show a suggested edit.');
    }
    if (!written.trim()) throw new AuthorError(emptyMessage);
    // No read gives a revision then, so asking for one would not help.
    if (latest.current.hasEditorCrashed()) return undefined;
    const base = lastRead.current;
    if (!base || base.revision !== revision) {
      throw new AuthorError(readFirstMessage);
    }
    const textNow = await readSlide();
    if (textNow === undefined) return undefined;
    if (isBusy.current) throw new AuthorError(applyingMessage);
    // Another suggestion can have used the revision in the meantime.
    if (lastRead.current !== base) throw new AuthorError(readFirstMessage);
    if (
      textNow !== base.text ||
      whereIs(base.place, store.getState()) !== 'open'
    ) {
      throw new AuthorError(slideChangedMessage);
    }
    const { markdown: text, problems } = storeBlocks(written, {
      earlier: base.text,
      newId: () => crypto.randomUUID(),
    });
    if (problems.length) {
      throw new AuthorError([...problems, keepPartsMessage].join('\n'));
    }
    const result = latest.current.checkSlideText(text);
    if (result.status === 'refused') throw new AuthorError(result.reason);
    if (result.status === 'unchanged') return { status: 'unchanged' as const };

    lastRead.current = null;
    const earlier = cardRef.current;
    const hasReplacedEarlier = earlier !== null && earlier.state !== 'applied';
    outcome.current = 'waiting';
    const next: Card = {
      kind: 'slide',
      id: base.revision,
      suggestion: base.revision,
      slideTitle: base.place.title,
      before: base.text,
      after: result.text,
      given: text,
      compared: comparedOf(base.text, result.text, text),
      state: 'waiting',
      hasReplacedEarlier,
      canApply: earlier === null,
      isUnsaved: false,
      canUndo: false,
      place: base.place,
    };
    show(next);
    return {
      status: 'waiting' as const,
      hasReplacedEarlier,
      slide: base.place.title,
    };
  };

  /** The revision of the last read, while the open slide still has that text. */
  const revisionOf = (text: string | undefined) => {
    const last = lastRead.current;
    if (!last || last.text !== text) return undefined;
    return whereIs(last.place, store.getState()) === 'open'
      ? last.revision
      : undefined;
  };

  return { read, readSlide, revisionOf, suggest };
}
