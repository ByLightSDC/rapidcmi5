# RapidCMI5 React editor

Embed the course editor in a React 18 browser application. Install the editor
and UI at the same version. The editor supplies its own Redux store.

```sh
npm install @rapid-cmi5/react-editor@1 @rapid-cmi5/ui@1 react@18 react-dom@18 react-redux@9 @reduxjs/toolkit@2 react-router@^7.4.0 @emotion/react@^11.14.0 @emotion/styled@^11.14.1
```

To avoid errors in third-party declarations, set `"skipLibCheck": true` in
your host’s `tsconfig.json`, as Vite’s React template does.

## Mount the editor

Use a page with a `<div id="root"></div>`. Give the editor room to fill the
window and wrap it in the theme provider for the CSS variables it needs.
The notifications provider displays save results.

```tsx
import { createRoot } from 'react-dom/client';
import { RapidCmi5 } from '@rapid-cmi5/react-editor';
import { AppNotificationsProvider, ProductThemeProvider } from '@rapid-cmi5/ui';

const root = document.getElementById('root');
if (!root) throw new Error('Missing editor root');

createRoot(root).render(
  <ProductThemeProvider preference="system">
    <AppNotificationsProvider>
      <RapidCmi5 />
    </AppNotificationsProvider>
  </ProductThemeProvider>,
);
```

```css
body {
  margin: 0;
}

#root {
  height: 100vh;
}
```

Choose **Open** on the RapidCMI5 tutorial to try a course in browser storage.
Clearing site data removes projects kept only in that browser.
