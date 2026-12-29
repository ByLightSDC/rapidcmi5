import { httpStatus } from '../utils/httpStatus';
import { isSameAddress } from './isSameAddress';
import { notSavedYetNoticeMs, savedAgainNoticeMs } from './policy';

/**
 * What is known about the finished work of the learner. Only `saved` and
 * `savedAgain` rest on an accepted save or on a read of the stored record. In
 * every other state a save can be stored although its answer never came.
 * - `nothingYet`: nothing was read or saved, and nothing is finished.
 * - `saved`: the LMS holds all finished work.
 * - `savedAgain`: the same, shortly after the learner was told otherwise.
 * - `saving`: a save is on its way.
 * - `unordered`: every save is accepted, but an older one was open together with
 *   the newest one, so the LMS can hold either of them.
 * - `waiting`: a save or a grading has no end yet, and it takes long.
 * - `notSaved`: a save failed, was refused, or has an answer that proves nothing.
 * - `notLoaded`: the stored record is not read, so nothing is written.
 * - `sessionEnded`: the LMS has said that the session is over.
 */
export type SaveState =
  | 'nothingYet'
  | 'saved'
  | 'savedAgain'
  | 'saving'
  | 'unordered'
  | 'waiting'
  | 'notSaved'
  | 'notLoaded'
  | 'sessionEnded';

/** A read, a write or a grading that has not ended yet. */
interface OpenRequest {
  slowTimer: ReturnType<typeof setTimeout>;
}

interface Save extends OpenRequest {
  /** What was sent, to tell if two saves that overlap differ at all. */
  content: string;
}

/** The result is in the record at once, and the credit for the slide only later. */
interface Grading extends OpenRequest {
  /** A save has started since the grading began. */
  hasSave?: boolean;
  hasEnded?: boolean;
}

/** The learner reads about these until a later save is confirmed. */
const isTroubled = (state: SaveState) =>
  ['waiting', 'notSaved', 'notLoaded', 'sessionEnded'].includes(state);

/** An answer as the client of the player hands it over. */
interface StoreAnswer {
  config?: { url?: string };
  request?: { responseURL?: string };
}

/**
 * An LMS answers a write that it has completed with 204, from the address that
 * the write was sent to. Other answers arrive as a success too, such as a 202 for
 * a write that is still to be done. The browser also follows a redirect, and then
 * it can ask for the new address without sending the work there. The answer does
 * not tell if it did, so it is no proof that the work is stored.
 */
export const isCompletedWrite = (answer: unknown, baseAddress: string) => {
  const { config, request } = (answer ?? {}) as StoreAnswer;
  const askedAddress = config?.url;
  const finalAddress = request?.responseURL;
  return (
    httpStatus(answer) === 204 &&
    !!askedAddress &&
    !!finalAddress &&
    isSameAddress(askedAddress, finalAddress, baseAddress)
  );
};

/** The LMS did not store a save that it refused with one of these. */
const isRefusal = (status = 0) =>
  status >= 400 && status < 500 && ![408, 425, 429].includes(status);

/**
 * Follows the saves that the player makes and knows whether the newest one is
 * confirmed. It never starts, repeats, changes or holds back a request.
 */
export class SaveLine {
  private state: SaveState = 'nothingYet';
  private readonly listeners = new Set<() => void>();

  /** The writes without an answer. Those of an earlier load can still land. */
  private readonly openSaves = new Set<Save>();
  private newestSave?: Save;
  private isNewestAccepted = true;
  /** An older save has ended after the newest one began, so it can have replaced it. */
  private canBeReplaced = false;
  private openRead?: OpenRequest;
  /** Gradings that go on, and those that ended before a save could carry them. */
  private readonly gradings = new Set<Grading>();
  private noticeTimer?: ReturnType<typeof setTimeout>;

  readonly getState = (): SaveState => this.state;

  /** A warning can remain visible while a save or its confirmation is open. */
  hasOpenWork(): boolean {
    return (
      this.openSaves.size > 0 ||
      !!this.openRead ||
      [...this.gradings].some((grading) => !grading.hasEnded)
    );
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * The unit is loaded, and its new record has nothing to save yet. Work of the
   * earlier load that was not confirmed is not in that record, and neither is
   * the credit of a grading that goes on. The learner sees that until a save of
   * the new load is accepted.
   */
  startLoad(): void {
    clearTimeout(this.openRead?.slowTimer);
    this.openRead = undefined;
    this.gradings.forEach((grading) => {
      clearTimeout(grading.slowTimer);
      grading.hasEnded = true;
    });
    const isMissing =
      this.gradings.size > 0 ||
      (this.openSaves.size === 0 &&
        (this.state === 'saving' || isTroubled(this.state)));
    if (isMissing) this.fail('notSaved');
  }

  /** The stored record is read, and the record of this visit is based on it. */
  confirmRead(): void {
    if (this.state === 'nothingYet') this.show('saved');
  }

  /**
   * Follows a grading until its end. A save that starts before then can miss the
   * credit for the slide, so it does not end the doubt. Returns the end of the
   * grading.
   */
  trackGrading(): () => void {
    const grading: Grading = this.open('waiting');
    this.gradings.add(grading);
    this.showSaving();

    return () => {
      // The unit was loaded again in the meantime.
      if (grading.hasEnded) return;
      clearTimeout(grading.slowTimer);
      grading.hasEnded = true;
      if (grading.hasSave) this.gradings.delete(grading);
      if ([...this.gradings].some(({ hasEnded }) => !hasEnded)) return;

      if (this.gradings.size === 0) this.confirm();
      // The write that follows a successful read carries the result.
      else if (!this.openRead && this.state !== 'notLoaded') {
        this.fail('notSaved');
      }
    };
  }

  /** Follows the read that a save waits for while the stored record is unknown. */
  trackRead(read: Promise<unknown>): void {
    const request = this.open('notLoaded');
    this.openRead = request;
    this.showSaving();

    const close = () => {
      clearTimeout(request.slowTimer);
      const isCurrent = this.openRead === request;
      if (isCurrent) this.openRead = undefined;
      return isCurrent;
    };
    read.then(
      // The write follows at once. The record is read now, but the work is not stored.
      () => {
        if (close() && this.state === 'notLoaded') this.show('waiting');
      },
      (error) => {
        if (close()) {
          this.fail(httpStatus(error) === 401 ? 'sessionEnded' : 'notLoaded');
        }
      },
    );
  }

  /** Follows a write of the newest record from its start to its end. */
  trackSave(write: Promise<unknown>, content: string): void {
    this.gradings.forEach((grading) => {
      if (grading.hasEnded) this.gradings.delete(grading);
      else grading.hasSave = true;
    });
    const save: Save = { ...this.open('waiting'), content };
    this.openSaves.add(save);
    this.newestSave = save;
    this.isNewestAccepted = false;
    this.canBeReplaced = false;
    this.showSaving();

    // The player can move to another address before the answer comes.
    const { baseURI } = document;
    write.then(
      (answer) => this.settle(save, isCompletedWrite(answer, baseURI)),
      (error) => this.settle(save, false, httpStatus(error)),
    );
  }

  /** The newest record could not even be sent, so no older save confirms it. */
  failToSend(): void {
    this.newestSave = undefined;
    this.isNewestAccepted = false;
    this.fail('notSaved');
  }

  private open(slowState: SaveState): OpenRequest {
    return {
      slowTimer: setTimeout(() => {
        if (!isTroubled(this.state)) this.show(slowState);
      }, notSavedYetNoticeMs),
    };
  }

  private settle(save: Save, isAccepted: boolean, status?: number): void {
    clearTimeout(save.slowTimer);
    this.openSaves.delete(save);
    if (save === this.newestSave) {
      this.isNewestAccepted = isAccepted;
    } else if (isRefusal(status)) {
      // The newest save carries the same work, so only its own answer counts.
      this.confirm();
      return;
    } else if (save.content !== this.newestSave?.content) {
      this.canBeReplaced = true;
    }

    if (isAccepted) this.confirm();
    else this.fail(status === 401 ? 'sessionEnded' : 'notSaved');
  }

  /**
   * The one rule for saying that work is saved. The newest save is accepted, no
   * other one can have replaced it, and no result still waits for its save.
   */
  private confirm(): void {
    const isEverySaveAccepted =
      this.isNewestAccepted &&
      this.openSaves.size === 0 &&
      this.gradings.size === 0;
    if (!isEverySaveAccepted) return;

    if (this.canBeReplaced) {
      if (this.state === 'waiting') this.show('notSaved');
      else if (!isTroubled(this.state)) this.show('unordered');
      return;
    }
    if (!isTroubled(this.state)) {
      this.show('saved');
      return;
    }
    this.show('savedAgain');
    this.noticeTimer = setTimeout(() => this.show('saved'), savedAgainNoticeMs);
  }

  /** A new save does not take back what the learner was already told. */
  private showSaving(): void {
    if (!isTroubled(this.state)) this.show('saving');
  }

  /** A later failure is most likely the same one, so the reason stays in sight. */
  private fail(state: SaveState): void {
    if (this.state !== 'sessionEnded') this.show(state);
  }

  private show(state: SaveState): void {
    if (state === this.state) return;
    clearTimeout(this.noticeTimer);
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }
}

/** The one line of the page. */
export const saveLine = new SaveLine();
