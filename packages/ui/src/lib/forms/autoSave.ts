import { createContext, useLayoutEffect, useMemo, useRef } from 'react';

type AutoSave = {
  flush: () => Promise<void> | void;
  cancel: () => void;
};

const forms = new Set<AutoSave>();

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
 * Returns why the parent editor does not hold what the field saved last, or
 * nothing when it does.
 */
type Holds = () => string | undefined;

/** A mounted form or nested editor of a field. */
export type FieldConnection = {
  /** Records the raw values of a change at once. */
  change: (values: unknown) => void;
  /** Records that the form saved the values it changed. */
  clean: () => void;
  disconnect: () => void;
};

type FieldScope = Map<string, FieldAttachment>;

const scopes = new WeakMap<object, FieldScope>();

const closedReason = 'The field closed before its change was saved.';
const removedReason = 'The block was removed before its change was saved.';

/** One field of one block instance under an editor. */
export class FieldAttachment {
  private draft: FieldDraft | undefined;
  private owner: FieldConnection | undefined;
  /** Set when the owner saved the draft, which counts once the block holds it. */
  private saved = false;
  /** Counts the changes, so that a capture sees whether the author typed meanwhile. */
  private revision = 0;
  /** Set when a capture gave up on this field, until a new change or capture. */
  private stalled = false;
  private readonly connections = new Map<FieldConnection, Settle>();
  private readonly holders = new Set<Holds>();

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
        this.revision += 1;
        this.stalled = false;
        this.saved = false;
        this.draft = { key: this.key, values };
        this.owner = connection;
        this.scope.set(this.key, this);
      },
      clean: () => {
        // A save that ends after a capture gave up must not count as
        // captured, and a new form must not discard what an old one left.
        if (!this.draft || this.owner !== connection || this.stalled) return;
        this.saved = true;
        this.confirmSaved();
      },
      disconnect: () => {
        this.connections.delete(connection);
        this.release();
      },
    };
    this.connections.set(connection, settle);
    this.scope.set(this.key, this);
    return connection;
  }

  /** Lets the block confirm that its parent editor holds the saved values. */
  retain(holds: Holds): () => void {
    this.holders.add(holds);
    this.scope.set(this.key, this);
    return () => {
      this.holders.delete(holds);
      this.release();
    };
  }

  /** Remembers that a capture gave up while this field was settling. */
  stall(): void {
    this.stalled = true;
  }

  /**
   * Settles the pending values, then checks with the same connection and
   * block that the parent editor holds them. Nothing is applied once the
   * signal says the capture has ended.
   */
  async capture(signal: AbortSignal): Promise<void> {
    if (!this.pendingDraft()) return;
    const revision = this.revision;
    const owner = this.owner;
    const settle = owner && this.connections.get(owner);
    if (!owner || !settle) throw new FieldCaptureError(this.key, closedReason);
    const holders = [...this.holders];
    try {
      await settle(signal);
    } catch (error) {
      if (signal.aborted) return;
      throw new FieldCaptureError(this.key, reasonOf(error));
    }
    if (signal.aborted) return;
    // A block or form that went away during the save confirms nothing.
    if (
      holders.length === 0 ||
      holders.some((holds) => !this.holders.has(holds))
    ) {
      throw new FieldCaptureError(this.key, removedReason);
    }
    if (!this.connections.has(owner)) {
      throw new FieldCaptureError(this.key, closedReason);
    }
    // The save itself may have confirmed the draft already.
    if (!this.draft) return;
    const reason = this.missing();
    if (reason) throw new FieldCaptureError(this.key, reason);
    // A change typed during the save stays pending for the next round.
    if (this.revision === revision) this.forget();
  }

  /** Returns why the parent editor does not hold the saved values. */
  private missing(): string | undefined {
    if (this.holders.size === 0) return removedReason;
    for (const holds of this.holders) {
      const reason = holds();
      if (reason) return reason;
    }
    return undefined;
  }

  /** Drops a saved draft once the parent editor holds it. */
  private confirmSaved(): void {
    if (!this.missing()) this.forget();
  }

  private forget(): void {
    this.stalled = false;
    this.saved = false;
    this.draft = undefined;
    this.owner = undefined;
    this.release();
  }

  /** Drops the field once nothing refers to it and nothing is pending. */
  private release(): void {
    if (this.draft || this.connections.size > 0 || this.holders.size > 0) {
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
    scope = new Map();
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
 * Gives a field of a block instance its attachment under the editor that owns
 * the document, so that a capture of that editor reaches it. A draft outlives
 * the form that made it until it is saved or captured.
 * @param editor The root editor of the document, or nothing outside one
 * @param key The block instance and field, unique under the editor
 * @param holds Returns why the parent editor does not hold the saved values
 */
export function useFieldAttachment(
  editor: object | null | undefined,
  key: string,
  holds: Holds,
): FieldAttachment | undefined {
  const latestHolds = useRef(holds);
  useLayoutEffect(() => {
    latestHolds.current = holds;
  }, [holds]);

  const attachment = useMemo(() => {
    if (!editor) return undefined;
    const scope = scopeOf(editor);
    return scope.get(key) ?? new FieldAttachment(key, scope);
  }, [editor, key]);
  useLayoutEffect(
    () => attachment?.retain(() => latestHolds.current()),
    [attachment],
  );
  return attachment;
}

/** Returns the raw values of every field under the editor that it may not hold. */
export function getFieldDrafts(editor: object): FieldDraft[] {
  return [...(scopes.get(editor)?.values() ?? [])].flatMap(
    (field) => field.pendingDraft() ?? [],
  );
}

/**
 * Settles every pending field under the editor and resolves once the editor
 * holds their values. It rejects with a FieldCaptureError when a save fails,
 * a form closed with a change or the fields do not settle within 2 seconds.
 * A save that ends later changes nothing, neither this capture nor the form.
 */
export function captureFields(editor: object): Promise<void> {
  const scope = scopes.get(editor);
  if (!scope) return Promise.resolve();
  const controller = new AbortController();
  let ended = false;
  let current: FieldAttachment | undefined;
  const pendingFields = () =>
    [...scope.values()].filter((field) => field.pendingDraft());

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
