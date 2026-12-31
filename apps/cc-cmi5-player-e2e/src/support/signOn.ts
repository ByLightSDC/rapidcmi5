import type { BrowserContext, Route } from '@playwright/test';

export const defaultSignOnUrl = 'https://sign-on.example.com';

/** A made-up sign-on page that lets the learner in at once. */
export class SignOn {
  private nonce: string | null = null;

  constructor(
    private readonly unexpected: string[],
    private readonly playerOrigin: string,
  ) {}

  async serve(context: BrowserContext, url = defaultSignOnUrl) {
    await context.route(`${url}/**`, (route) => this.answer(route));
  }

  private answer(route: Route) {
    const url = new URL(route.request().url());
    const returnTo = url.searchParams.get('redirect_uri') ?? '';
    // No route may see where this page leads, so it may only lead to the player.
    const isPlayer =
      URL.canParse(returnTo) && new URL(returnTo).origin === this.playerOrigin;
    if (url.pathname.endsWith('/auth') && isPlayer) {
      this.nonce = url.searchParams.get('nonce');
      const result = new URLSearchParams({
        state: url.searchParams.get('state') ?? '',
        code: 'made-up',
      });
      const location = new URL(returnTo);
      location.hash = result.toString();
      // The page leads on by itself, because a made-up answer in WebKit cannot redirect.
      return route.fulfill({
        contentType: 'text/html',
        body: `<script>location.replace(${JSON.stringify(location.href)})</script>`,
      });
    }
    if (url.pathname.endsWith('/token')) {
      const token = this.token();
      return route.fulfill({
        json: { access_token: token, id_token: token, refresh_token: token },
      });
    }
    this.unexpected.push(`${route.request().method()} ${url.href}`);
    return route.abort();
  }

  private token() {
    const now = Math.floor(Date.now() / 1000);
    const claims = { iat: now, exp: now + 3600, nonce: this.nonce };
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return `header.${body}.signature`;
  }
}
