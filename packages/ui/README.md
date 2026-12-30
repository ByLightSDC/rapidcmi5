# RapidCMI5 UI

Shared React components and styles for the course editor and player.
Import components from `@rapid-cmi5/ui`. The package loads its component
stylesheets, and your application supplies the fonts.

To avoid errors in third-party declarations, set `"skipLibCheck": true` in
your host’s `tsconfig.json`, as Vite’s React template does.

## Theme

Wrap the editor in `ProductThemeProvider` to supply the Material UI theme
and the CSS variables its components use.

```tsx
import { ProductThemeProvider } from '@rapid-cmi5/ui';

export function Example() {
  return (
    <ProductThemeProvider preference="system">
      <button>Open a course</button>
    </ProductThemeProvider>
  );
}
```

The default preference follows the device. Use `"light"` or `"dark"` to
choose a fixed theme.
