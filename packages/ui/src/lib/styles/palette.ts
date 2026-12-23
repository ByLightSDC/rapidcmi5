import type { LegacySections } from './theme/legacy';

// The custom sections that the shared theme carries for older screens. The
// shape is defined beside the adapter that fills it from the tokens.
declare module '@mui/material/styles' {
  interface Theme {
    accordion: LegacySections['accordion'];
    activity: LegacySections['activity'];
    breadcrumbs: LegacySections['breadcrumbs'];
    button: LegacySections['button'];
    card: LegacySections['card'];
    form: LegacySections['form'];
    gradients: LegacySections['gradients'];
    header: LegacySections['header'];
    input: LegacySections['input'];
    nav: LegacySections['nav'];
  }
}
