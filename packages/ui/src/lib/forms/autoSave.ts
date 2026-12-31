import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';

type AutoSave = {
  showErrors?: () => void;
  flush: () => Promise<void> | void;
  cancel: () => void;
};

const forms = new Set<AutoSave>();

/** An explicit save shows problems without submitting the forms or blocking drafts. */
export function showActivityErrors() {
  forms.forEach((form) => form.showErrors?.());
}

export function registerAutoSave(form: AutoSave) {
  forms.add(form);
  return () => {
    forms.delete(form);
  };
}

/**
 * Saves the pending edits of every autosaved form on the page.
 * @deprecated A capture of the editor's fields replaces it, see captureFields.
 */
export async function flushPendingAutoSaves(): Promise<void> {
  await Promise.all(Array.from(forms, (form) => form.flush()));
}

/**
 * Drops the pending edits of every autosaved form on the page.
 * @deprecated Kept for callers outside this repository.
 */
export function cancelPendingAutoSaves(): void {
  forms.forEach((form) => form.cancel());
}

/** How long a capture waits for the fields of an editor. */
const captureTimeout = 2000;

/** The raw values of a field that its editor may not hold yet. */
export type FieldDraft = {
  /** The block instance and field, as given to useFieldAttachment. */
  key: string;
  /** The values as the author typed them, before any validation. */
  values: unknown;
  /** Why the block did not accept these values, once a save showed it. */
  error?: string;
};

/** Says why a capture did not finish. The field keeps its draft. */
export class FieldCaptureError extends Error {
  constructor(
    readonly key: string,
    reason: string,
  ) {
    super(reason);
    this.name = 'FieldCaptureError';
  }
}

/**
 * Starts the save of the pending values at once and settles when that save is
 * done. It rejects with the reason the author sees. Once the signal aborts,
 * the save must no longer change the form.
 */
type Settle = (signal: AbortSignal) => Promise<void>;

/**
 * Returns why the parent editor does not hold the field's values, or nothing
 * when it does.
 */
export type FieldVerifier = (values: unknown) => string | undefined;

/** Gives the name that the author sees at the field, if it has one. */
export type FieldName = () => string | undefined;

/** A mounted form or nested editor of a field. */
export type FieldConnection = {
  /** Records the raw values of a change at once. */
  change: (values: unknown) => void;
  /** Records that the values this connection changed were saved. */
  clean: () => void;
  /** Records that a save passed the current values on before it returned. */
  written: () => void;
  disconnect: () => void;
};

class FieldScope extends Map<string, FieldAttachment> {
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  changed() {
    this.listeners.forEach((listener) => listener());
  }
}

const scopes = new WeakMap<object, FieldScope>();

const closedReason = 'The field closed before its change was saved.';
const removedReason = 'The block was removed before its change was saved.';

/** One field of one block instance under an editor. */
export class FieldAttachment {
  private draft: FieldDraft | undefined;
  private owner: FieldConnection | undefined;
  /** Set when the owner saved the draft, which counts once a verifier agrees. */
  private saved = false;
  /** Counts the changes, so that a capture sees whether the author typed meanwhile. */
  private revision = 0;
  private flushedRevision = 0;
  private writtenRevision = 0;
  /** Set when a capture gave up on this field, until a new change or capture. */
  private stalled = false;
  /** Set when a save went on without the draft, until a new change. */
  private leftOut = false;
  private readonly connections = new Map<FieldConnection, Settle>();
  private readonly verifiers = new Map<FieldVerifier, FieldName | undefined>();

  constructor(
    readonly key: string,
    private readonly scope: FieldScope,
  ) {}

  /** Returns the draft unless the parent editor already holds it. */
  pendingDraft(): FieldDraft | undefined {
    if (this.draft && this.saved) this.confirmSaved();
    return this.draft;
  }

  /** Lets a mounted form or nested editor publish and settle this field. */
  connect(settle: Settle): FieldConnection {
    const connection: FieldConnection = {
      change: (values) => {
        const wasOpen = this.hasOpenDraft();
        this.revision += 1;
        this.stalled = false;
        this.saved = false;
        this.leftOut = false;
        this.draft = { key: this.key, values };
        this.owner = connection;
        this.scope.set(this.key, this);
        if (!wasOpen) this.scope.changed();
      },
      clean: () => {
        // A save that ends after a capture gave up must not count as
        // captured, and a new form must not discard what an old one left.
        if (!this.draft || this.owner !== connection || this.stalled) return;
        this.saved = true;
        this.confirmSaved();
      },
      written: () => {
        if (this.owner === connection) this.writtenRevision = this.revision;
      },
      disconnect: () => {
        const wasOpen = this.hasOpenDraft();
        this.connections.delete(connection);
        this.release();
        if (wasOpen && !this.hasOpenDraft()) this.scope.changed();
      },
    };
    this.connections.set(connection, settle);
    this.scope.set(this.key, this);
    return connection;
  }

  /** Lets a block or form confirm that the parent editor holds the values. */
  verify(verifier: FieldVerifier, name?: FieldName): () => void {
    this.verifiers.set(verifier, name);
    this.scope.set(this.key, this);
    return () => {
      this.verifiers.delete(verifier);
      this.release();
    };
  }

  /**
   * Tells whether an open form or editor still shows a pending draft. A page
   * asks this while it renders, so nothing is changed or reported here.
   */
  hasOpenDraft(): boolean {
    if (!this.draft || (this.saved && !this.missing())) return false;
    return this.owner !== undefined && this.connections.has(this.owner);
  }

  /** Returns the name of the field whose check does not accept the draft. */
  refusedName(): string | undefined {
    for (const [verifier, name] of this.verifiers) {
      const refused = verifier(this.draft?.values) && name?.();
      if (refused) return refused;
    }
    return undefined;
  }

  /** Removes and returns the draft once no open form or editor can save it. */
  take(): FieldDraft | undefined {
    const draft = this.pendingDraft();
    if (!draft || this.hasOpenDraft()) return undefined;
    this.forget();
    return draft;
  }

  /** Keeps the draft of a closed form, but lets it hold up nothing any more. */
  leaveOut(): void {
    if (this.pendingDraft() && !this.hasOpenDraft()) this.leftOut = true;
  }

  /** Whether the draft still has to be saved or discarded. */
  isUnsaved(): boolean {
    return this.pendingDraft() !== undefined && !this.leftOut;
  }

  /** Starts the current change once and confirms it if the block took it at once. */
  flush(signal: AbortSignal): boolean {
    if (!this.draft || this.saved || this.flushedRevision === this.revision) {
      return false;
    }
    const settle = this.owner && this.connections.get(this.owner);
    if (!settle) return false;

    const revision = this.revision;
    this.flushedRevision = revision;
    settle(signal).catch((error: unknown) => {
      // The form reports the failure. Keep its reason with the same draft.
      if (this.draft && this.revision === revision) {
        this.draft = { ...this.draft, error: reasonOf(error) };
      }
    });
    // The field can close before it is drawn again and confirms this itself.
    if (this.draft && this.writtenRevision === revision) {
      this.saved = true;
      this.confirmSaved();
    }
    return true;
  }

  /** Remembers that a capture gave up while this field was settling. */
  stall(): void {
    this.stalled = true;
  }

  /**
   * Settles the pending values, then checks with the same connection and
   * verifiers that the parent editor holds them. Nothing is applied once the
   * signal says the capture has ended.
   */
  async capture(signal: AbortSignal): Promise<void> {
    if (!this.pendingDraft()) return;
    const revision = this.revision;
    const owner = this.owner;
    const settle = owner && this.connections.get(owner);
    if (!owner || !settle) throw this.fail(closedReason);
    const verifiers = [...this.verifiers.keys()];
    try {
      await settle(signal);
    } catch (error) {
      if (signal.aborted) return;
      throw this.fail(reasonOf(error));
    }
    if (signal.aborted) return;
    // A block or form that went away during the save confirms nothing.
    if (
      verifiers.length === 0 ||
      verifiers.some((verifier) => !this.verifiers.has(verifier))
    ) {
      throw this.fail(removedReason);
    }
    if (!this.connections.has(owner)) throw this.fail(closedReason);
    // The save itself may have confirmed the draft already.
    if (!this.draft) return;
    const reason = this.missing();
    if (reason) throw this.fail(reason);
    // A change typed during the save stays pending for the next round.
    if (this.revision === revision) this.forget();
  }

  /** Returns why the parent editor does not hold the draft's values. */
  private missing(): string | undefined {
    if (this.verifiers.size === 0) return removedReason;
    const values = this.draft?.values;
    for (const verifier of this.verifiers.keys()) {
      const reason = verifier(values);
      if (reason) return reason;
    }
    return undefined;
  }

  /** Drops a saved draft that the parent editor holds, else keeps its reason. */
  private confirmSaved(): void {
    const reason = this.missing();
    if (!reason) {
      this.forget();
    } else if (this.draft) {
      this.draft = { ...this.draft, error: reason };
    }
  }

  private fail(reason: string): FieldCaptureError {
    if (this.draft) this.draft = { ...this.draft, error: reason };
    return new FieldCaptureError(this.key, reason);
  }

  private forget(): void {
    this.stalled = false;
    this.saved = false;
    this.leftOut = false;
    this.draft = undefined;
    this.scope.changed();
    this.owner = undefined;
    this.release();
  }

  /** Drops the field once nothing refers to it and nothing is pending. */
  private release(): void {
    if (this.draft || this.connections.size > 0 || this.verifiers.size > 0) {
      return;
    }
    if (this.scope.get(this.key) === this) this.scope.delete(this.key);
  }
}

const reasonOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const scopeOf = (editor: object): FieldScope => {
  let scope = scopes.get(editor);
  if (!scope) {
    scope = new FieldScope();
    scopes.set(editor, scope);
  }
  return scope;
};

/**
 * The field of the block around a form. Forms outside a block, such as the
 * Save dialog, have none and are never captured.
 */
export const FieldCaptureContext = createContext<FieldAttachment | undefined>(
  undefined,
);

/**
 * Marks edits the editor cannot see yet, including the first change in a
 * field waiting for blur and a draft taken back before the form saved it.
 */
export const FieldEditContext = createContext<(() => void) | undefined>(
  undefined,
);

/** Keeps the latest verifier in a ref and registers it while mounted. */
function useVerifier(
  attachment: FieldAttachment | undefined,
  verifier: FieldVerifier,
  name?: FieldName,
) {
  const latest = useRef({ verifier, name });
  useLayoutEffect(() => {
    latest.current = { verifier, name };
  }, [verifier, name]);
  useLayoutEffect(
    () =>
      attachment?.verify(
        (values) => latest.current.verifier(values),
        () => latest.current.name?.(),
      ),
    [attachment],
  );
}

/**
 * Gives a field of a block instance its attachment under the editor that owns
 * the document, so that a capture of that editor reaches it. A draft outlives
 * the form that made it until the parent editor holds it.
 * @param editor The root editor of the document, or nothing outside one
 * @param key The block instance and field, unique under the editor
 * @param verifier Returns why the parent editor does not hold the values
 * @param name Returns the name that the author sees at the field
 */
export function useFieldAttachment(
  editor: object | null | undefined,
  key: string,
  verifier: FieldVerifier,
  name?: FieldName,
): FieldAttachment | undefined {
  const attachment = useMemo(() => {
    if (!editor) return undefined;
    const scope = scopeOf(editor);
    return scope.get(key) ?? new FieldAttachment(key, scope);
  }, [editor, key]);
  useVerifier(attachment, verifier, name);
  return attachment;
}

/**
 * Lets a form inside a block add its own check, for values that its save
 * does not pass on to the block, with the name of the field that it checks.
 */
export function useFieldVerifier(
  verifier: FieldVerifier,
  name?: FieldName,
): void {
  useVerifier(useContext(FieldCaptureContext), verifier, name);
}

/**
 * Tracks edits in open fields that have not reached the slide yet. The author
 * can no longer see or save the draft of a field that has closed.
 */
export function useHasFieldDrafts(editor: object) {
  const scope = scopeOf(editor);
  return useSyncExternalStore(scope.subscribe, () =>
    [...scope.values()].some((field) => field.hasOpenDraft()),
  );
}

/** Returns the raw values of every field under the editor that it may not hold. */
export function getFieldDrafts(editor: object): FieldDraft[] {
  return [...(scopes.get(editor)?.values() ?? [])].flatMap(
    (field) => field.pendingDraft() ?? [],
  );
}

/**
 * Lists the fields that the author sees under the editor with a change that
 * the editor does not hold, such as text that its block refuses.
 * @returns The name of each field, or undefined for a field without a name
 */
export function getOpenFieldNames(editor: object): (string | undefined)[] {
  return [...(scopes.get(editor)?.values() ?? [])]
    .filter((field) => field.hasOpenDraft())
    .map((field) => field.refusedName());
}

/**
 * Removes and returns the drafts with the given keys whose form or nested
 * editor has closed, which no capture can save, so that the caller can keep
 * them elsewhere or drop them. A draft whose form is still open stays.
 */
export function takeFieldDrafts(editor: object, keys: string[]): FieldDraft[] {
  const scope = scopes.get(editor);
  return keys.flatMap((key) => scope?.get(key)?.take() ?? []);
}

/**
 * Tells that a save went on without the drafts whose form or nested editor has
 * closed. They stay in getFieldDrafts, but do not count as unsaved any more.
 */
export function leaveOutClosedFields(editor: object): void {
  scopes.get(editor)?.forEach((field) => field.leaveOut());
}

/** Whether a draft under the editor still has to be saved or discarded. */
export function hasUnsavedFieldDrafts(editor: object): boolean {
  return [...(scopes.get(editor)?.values() ?? [])].some((field) =>
    field.isUnsaved(),
  );
}

/**
 * Writes waiting changes into this editor before its Markdown is read.
 * Slide forms update the editor synchronously. Validation and confirmation
 * can finish later, and a rejected value stays in its form.
 */
export function flushPendingFields(editor: object): void {
  const scope = scopes.get(editor);
  if (!scope) return;
  const { signal } = new AbortController();
  // A nested edit can change a parent field already visited in this round.
  const rounds = scope.size + 1;
  for (let round = 0; round < rounds; round++) {
    let changed = false;
    for (const field of scope.values()) {
      if (field.flush(signal)) changed = true;
    }
    if (!changed) break;
  }
}

/**
 * Settles every pending field under the editor and resolves once the editor
 * holds their values. It rejects with a FieldCaptureError when a save fails,
 * a form or block went away, the block did not accept the values or the
 * fields do not settle within 2 seconds. A save that ends later changes
 * nothing, neither this capture nor the form.
 * @param options.openOnly Leaves out the drafts of fields that have closed,
 * which no capture can save. They stay in getFieldDrafts.
 */
export function captureFields(
  editor: object,
  { openOnly = false } = {},
): Promise<void> {
  const scope = scopes.get(editor);
  if (!scope) return Promise.resolve();
  const controller = new AbortController();
  let ended = false;
  let current: FieldAttachment | undefined;
  const pendingFields = () =>
    [...scope.values()].filter((field) =>
      openOnly ? field.hasOpenDraft() : field.pendingDraft(),
    );

  const run = async () => {
    // Saving a field inside a nested editor changes that editor, so the
    // rounds repeat until nothing is pending.
    const rounds = scope.size + 1;
    for (let round = 0; round < rounds; round++) {
      const fields = pendingFields();
      if (fields.length === 0) return;
      for (const field of fields) {
        current = field;
        await field.capture(controller.signal);
        if (controller.signal.aborted) return;
      }
    }
    const [field] = pendingFields();
    if (field) {
      throw new FieldCaptureError(field.key, 'The field keeps changing.');
    }
  };

  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      ended = true;
      current?.stall();
      controller.abort();
      reject(
        new FieldCaptureError(
          current?.key ?? '',
          'The change is still being saved.',
        ),
      );
    }, captureTimeout);
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      if (ended) return;
      ended = true;
      settle();
    };
    run().then(
      () => finish(resolve),
      (error: unknown) => finish(() => reject(error)),
    );
  });
}
