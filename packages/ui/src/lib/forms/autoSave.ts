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

/** The editor awaits this before reading the current slide's content. */
export async function flushPendingAutoSaves(): Promise<void> {
  await Promise.all(Array.from(forms, (form) => form.flush()));
}

/** The editor calls this before removing or replacing the content being edited. */
export function cancelPendingAutoSaves(): void {
  forms.forEach((form) => form.cancel());
}
