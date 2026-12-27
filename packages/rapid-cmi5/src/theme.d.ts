import type { LegacySections } from '@rapid-cmi5/ui';

// The shared theme carries custom sections beside the ones of MUI. This tells the
// editor's own source about them. The compiler writes no copy of a declaration
// file, so the published package leaves the theme type of its users alone.
declare module '@mui/material/styles' {
  interface Theme extends LegacySections {}
}
