import { alpha, getContrastRatio, Theme } from '@mui/material/styles';
import { blend, decomposeColor, hslToRgb } from '@mui/system/colorManipulator';

const readable = 4.5;

/**
 * Paints a colour, which may be translucent, over the solid colour behind it. It
 * throws on a colour it cannot read, such as a name or a CSS variable.
 */
function paint(colour: string, behind: string): string {
  if (!colour || colour === 'transparent') return behind;
  const rgb = colour.startsWith('hsl') ? hslToRgb(colour) : colour;
  const { type, values } = decomposeColor(rgb);
  const [red, green, blue, opacity = 1] = values;
  const isRead =
    type.startsWith('rgb') &&
    !rgb.includes('%') &&
    [red, green, blue, opacity].every(Number.isFinite) &&
    opacity <= 1;
  if (!isRead) throw new Error(`Cannot read the colour "${colour}".`);
  return blend(behind, rgb, opacity);
}

function readableShade({ activity, palette }: Theme): string {
  const { action, background, common, primary } = palette;
  const page = paint(background.default, common.white);
  const card = paint(activity.backgroundColor ?? '', page);
  const hovered = paint(alpha(primary.main, action.hoverOpacity), card);
  const lowestContrast = (colour: string) =>
    Math.min(
      ...[card, hovered].map((surface) =>
        getContrastRatio(paint(colour, surface), surface),
      ),
    );
  const shade = [primary.main, primary.light].find(
    (colour) => lowestContrast(colour) >= readable,
  );
  if (shade) return shade;
  return lowestContrast(common.white) >= lowestContrast(common.black)
    ? common.white
    : common.black;
}

/**
 * The label colour of an outlined or text button on the activity card. An
 * organisation or course theme can set the card and the primary colour apart
 * from each other, so the first primary shade that stays readable is taken, at
 * rest and under the hover tint, and otherwise the better of black and white.
 * Nothing checks the colours of such a theme, so when one cannot be read the
 * label takes the link colour of the theme and the scenario still draws.
 */
export function activityActionColour(theme: Theme): string {
  try {
    return readableShade(theme);
  } catch {
    return theme.breadcrumbs?.underline ?? 'text.primary';
  }
}
