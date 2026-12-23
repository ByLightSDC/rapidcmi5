import { getContrastRatio, Theme } from '@mui/material/styles';
import { blend } from '@mui/system/colorManipulator';

const readable = 4.5;

/**
 * The label colour of an outlined or text button on the activity card. An
 * organisation theme can set the card and the primary colour apart from each
 * other, so the first primary shade that stays readable is taken, at rest and
 * under the hover tint. Black or white is the last resort.
 */
export function activityActionColour(theme: Theme): string {
  const { action, background, getContrastText, primary } = theme.palette;
  const card = theme.activity.backgroundColor ?? background.paper;
  const surfaces = [card, blend(card, primary.main, action.hoverOpacity)];
  const shade = [primary.main, primary.light].find((colour) =>
    surfaces.every((surface) => getContrastRatio(colour, surface) >= readable),
  );
  return shade ?? getContrastText(card);
}
