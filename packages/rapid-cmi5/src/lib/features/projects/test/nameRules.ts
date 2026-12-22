import type { ProjectNameRules } from '../OpenBackupDialog';

const MAX_LENGTH = 100;

function folderName(name: string) {
  return name
    .trim()
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
    .slice(0, MAX_LENGTH);
}

/** Stands in for the name rules of the app, for a given list of project folders. */
export function nameRulesFor(taken: string[] = []): ProjectNameRules {
  const isTaken = (name: string) => taken.includes(folderName(name));
  return {
    folderName,
    freeName: (name) => {
      let candidate = name;
      for (let count = 1; isTaken(candidate); count++) {
        const suffix = count === 1 ? '-imported' : `-imported-${count}`;
        candidate =
          folderName(name).slice(0, MAX_LENGTH - suffix.length) + suffix;
      }
      return candidate;
    },
    problem: (name) => {
      if (!name.trim()) return 'Enter a project name.';
      return isTaken(name)
        ? 'A project already has this name. Choose a different name.'
        : undefined;
    },
  };
}
