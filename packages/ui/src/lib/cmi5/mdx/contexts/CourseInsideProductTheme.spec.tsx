import '@testing-library/jest-dom/extend-expect';
import { render, screen } from '@testing-library/react';
import Button from '@mui/material/Button';
import { useTheme } from '@mui/material';
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';
import { generateLessonThemeStyleTag } from '../../../styles/lessonThemeStyles';
import { lightTheme } from '../../../styles/muiTheme';
import { darkTheme } from '../../../styles/muiThemeDark';
import { ProductThemeProvider } from '../../../styles/theme/ProductThemeProvider';
import { productTokens } from '../../../styles/theme/tokens';
import { CoursePresentationProvider } from './PresentationContext';

function PrimaryProbe({ label }: { label: string }) {
  const theme = useTheme();
  return (
    <span>
      {label} primary {theme.palette.primary.main}
    </span>
  );
}

function scopeOf(container: HTMLElement) {
  const scope = container.firstElementChild;
  if (!(scope instanceof HTMLElement)) {
    throw new Error('The product theme rendered no scope element.');
  }
  return scope;
}

describe('CoursePresentationProvider inside ProductThemeProvider', () => {
  it('keeps the author workspace colours when a branded course is shown inside it', () => {
    const courseTheme = {
      contentWidth: ContentWidthEnum.Small,
      light: { palette: { primary: { main: '#FF0000' } } },
      dark: { palette: { primary: { main: '#FF0000' } } },
    };

    const { container } = render(
      <ProductThemeProvider preference="light">
        <Button variant="contained">Workspace action</Button>
        <PrimaryProbe label="workspace" />
        <div className="branded-lesson">
          <style>
            {generateLessonThemeStyleTag('branded-lesson', courseTheme)}
          </style>
          <CoursePresentationProvider
            themeMode="light"
            baseLightTheme={lightTheme}
            baseDarkTheme={darkTheme}
            courseTheme={courseTheme}
          >
            <PrimaryProbe label="course" />
          </CoursePresentationProvider>
        </div>
      </ProductThemeProvider>,
    );

    expect(screen.getByText('course primary #FF0000')).toBeInTheDocument();
    expect(
      screen.getByText(
        `workspace primary ${productTokens.accent.light.interactive}`,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Workspace action' }),
    ).toHaveStyle({
      backgroundColor: productTokens.accent.light.fill,
    });
    expect(scopeOf(container).style.getPropertyValue('--rc-action')).toBe(
      productTokens.accent.light.fill,
    );

    const lessonStyle = container.querySelector('.branded-lesson > style');
    if (!(lessonStyle instanceof HTMLStyleElement) || !lessonStyle.sheet) {
      throw new Error('The lesson styles were not rendered.');
    }
    const lessonRules = Array.from(lessonStyle.sheet.cssRules).filter(
      (rule) => rule instanceof CSSStyleRule,
    );
    expect(lessonRules.length).toBeGreaterThan(0);
    for (const rule of lessonRules) {
      for (const selector of rule.selectorText.split(',')) {
        expect(selector.trim()).toMatch(/^\.branded-lesson\b/);
      }
      expect(rule.cssText).not.toContain('--rc-');
    }
  });
});
