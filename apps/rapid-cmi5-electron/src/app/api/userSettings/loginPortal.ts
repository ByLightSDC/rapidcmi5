// The colours of the sign-in page in one appearance.
export interface SignInPalette {
  background: string;
  heading: string;
  text: string;
  muted: string;
  badge: string;
  spinner: string;
  spinnerTrack: string;
  shadow: string;
}

export type SignInColours = Record<'light' | 'dark', SignInPalette>;

type SignInMode = keyof SignInColours;

// The token roles the sign-in page reads. The product tokens match this shape,
// so the main process passes them in and this module stays free of the ui package.
export interface SignInTokenSource {
  accent: Record<SignInMode, { fill: string; interactive: string }>;
  surface: Record<
    SignInMode,
    {
      canvas: string;
      heading: string;
      text: string;
      muted: string;
      divider: string;
      shadow: string;
    }
  >;
}

function paletteFor(
  tokens: SignInTokenSource,
  mode: SignInMode,
): SignInPalette {
  const surface = tokens.surface[mode];
  const accent = tokens.accent[mode];
  return {
    background: surface.canvas,
    heading: surface.heading,
    text: surface.text,
    muted: surface.muted,
    badge: accent.fill,
    spinner: accent.interactive,
    spinnerTrack: surface.divider,
    shadow: surface.shadow,
  };
}

export function signInColoursFrom(tokens: SignInTokenSource): SignInColours {
  return {
    light: paletteFor(tokens, 'light'),
    dark: paletteFor(tokens, 'dark'),
  };
}

function paletteVariables(palette: SignInPalette): string {
  return `--background: ${palette.background};
    --heading: ${palette.heading};
    --text: ${palette.text};
    --muted: ${palette.muted};
    --badge: ${palette.badge};
    --spinner: ${palette.spinner};
    --spinner-track: ${palette.spinnerTrack};
    --shadow: ${palette.shadow};`;
}

export function buildSplashHtml(
  message: string,
  detail: string,
  colours: SignInColours,
): string {
  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta name="color-scheme" content="light dark">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  :root {
    ${paletteVariables(colours.light)}
  }
  @media (prefers-color-scheme: dark) {
    :root {
      ${paletteVariables(colours.dark)}
    }
  }
  body {
    background: var(--background);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 100vh;
    gap: 20px;
    user-select: none;
    -webkit-user-select: none;
  }
  .shield {
    width: 56px;
    height: 56px;
    background: var(--badge);
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 28px;
    box-shadow: var(--shadow);
  }
  .message {
    font-size: 18px;
    font-weight: 600;
    color: var(--heading);
    letter-spacing: -0.01em;
  }
  .detail {
    font-size: 13px;
    color: var(--text);
    max-width: 340px;
    text-align: center;
    line-height: 1.65;
  }
  .spinner-wrap { display: flex; align-items: center; gap: 10px; margin-top: 4px; }
  .spinner {
    width: 18px;
    height: 18px;
    border: 2px solid var(--spinner-track);
    border-top-color: var(--spinner);
    border-radius: 50%;
    animation: spin 0.75s linear infinite;
  }
  .spinner-label { font-size: 12px; color: var(--muted); }
  @keyframes spin { to { transform: rotate(360deg); } }
</style>
</head>
<body>
  <div class="shield">🔐</div>
  <div class="message">${message}</div>
  <div class="detail">${detail}</div>
  <div class="spinner-wrap">
    <div class="spinner"></div>
    <span class="spinner-label">Connecting to identity provider...</span>
  </div>
</body>
</html>`;
  return html;
}

export function standardSplash(colours: SignInColours): string {
  return buildSplashHtml(
    'Signing In',
    'Complete sign-in in this window. You will be redirected automatically once authenticated.',
    colours,
  );
}
