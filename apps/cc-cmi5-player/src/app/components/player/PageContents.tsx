import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Box, Drawer, ListItemButton, useMediaQuery } from '@mui/material';
import { List, X } from 'lucide-react';
import {
  controlSizes,
  learnerLayout,
  PanelTitle,
  type TableOfContentsEntry,
  ToolbarButton,
  ToolButton,
} from '@rapid-cmi5/ui';
import { FramePlacesContext } from '../frame/FramePlaces';

type Headings = { entries: TableOfContentsEntry[] };

/** The list belongs to the current slide, including when its text is replaced. */
export function PageContents({
  children,
  entries,
}: Headings & { children: ReactNode }) {
  return (
    <>
      {entries.length > 1 && <PageLinks entries={entries} />}
      {children}
    </>
  );
}

function PageLinks({ entries }: Headings) {
  const frame = useContext(FramePlacesContext);
  const [standalone, setStandalone] = useState(false);
  const open = frame?.headingsOpen ?? standalone;
  const setOpen = frame?.setHeadingsOpen ?? setStandalone;
  const [active, setActive] = useState('');
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const slide = frame?.slide;
  const compactWindow = useMediaQuery(learnerLayout.compactWindow);
  const compact = frame?.headingsDrawer ?? compactWindow;
  const phone = useMediaQuery(learnerLayout.phoneWindow);
  const still = useMediaQuery('(prefers-reduced-motion: reduce)');

  useEffect(() => {
    setTrigger(document.getElementById('page-contents-trigger'));
    setPanel(document.getElementById('toc-portal-target'));
    return () => setOpen(false);
  }, [setOpen]);

  const close = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
  }, [setOpen]);

  useEffect(() => {
    if (!open) return;
    title.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (!compact && event.key === 'Escape' && !event.defaultPrevented)
        close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close, compact, open]);

  useEffect(() => {
    if (!open) return;
    const headings = entries.map(([, , , id]) => document.getElementById(id));
    const update = () => {
      const edge =
        (slide?.getBoundingClientRect().top ?? 0) + learnerLayout.header;
      let current = entries[0][3];
      for (const heading of headings) {
        if (heading && heading.getBoundingClientRect().top <= edge)
          current = heading.id;
      }
      setActive(current);
    };
    update();
    const scroller = slide ?? document;
    scroller.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      scroller.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [entries, open, slide]);

  if (!trigger || !panel) return null;
  const links = (
    <Box
      component="nav"
      aria-label="Table of Contents"
      sx={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        bgcolor: 'background.paper',
      }}
    >
      <PanelTitle
        variant="reading"
        ref={title}
        title="On this page"
        hideButton={
          <ToolButton
            variant="header"
            label="Close On this page"
            Icon={X}
            onClick={close}
          />
        }
      />
      <Box
        sx={{
          p: 2.5,
          overflow: 'auto',
          overscrollBehavior: 'contain',
          borderTop: 1,
          borderColor: 'divider',
        }}
      >
        {entries.map(([key, text, , id]) => (
          <ListItemButton
            key={key}
            component="a"
            href={`#${encodeURIComponent(id)}`}
            selected={active === id}
            aria-current={active === id ? 'location' : undefined}
            sx={{
              typography: 'body2',
              fontSize: controlSizes.text,
              letterSpacing: controlSizes.tracking,
              lineHeight: controlSizes.leading,
              color: 'var(--rc-muted)',
              borderLeft: 'var(--rc-learner-rule)',
              borderRadius: learnerLayout.panelLinkRadius,
              px: 1.5,
              pl: 1.875,
              py: 0.75,
              '&[aria-current="location"]': {
                color: 'var(--rc-link)',
                fontWeight: 600,
                bgcolor: 'var(--rc-tint)',
                borderLeft: 'var(--rc-focus-width) solid currentColor',
                pl: 1.75,
              },
              minHeight: controlSizes.target,
              '@media (pointer: coarse)': { minHeight: controlSizes.touch },
              overflowWrap: 'anywhere',
            }}
            onClick={(event) => {
              if (
                event.metaKey ||
                event.ctrlKey ||
                event.altKey ||
                event.shiftKey
              )
                return;
              const heading = document.getElementById(id);
              if (!heading) return;
              event.preventDefault();
              event.stopPropagation();
              if (compact) setOpen(false);
              requestAnimationFrame(() => {
                heading.tabIndex = -1;
                heading.focus({ preventScroll: true });
                heading.scrollIntoView({
                  behavior: still ? 'auto' : 'smooth',
                  block: 'start',
                });
              });
            }}
          >
            {text}
          </ListItemButton>
        ))}
      </Box>
    </Box>
  );

  return (
    <>
      {createPortal(
        <ToolbarButton
          ref={button}
          label="On this page"
          Icon={List}
          iconOnly={phone}
          aria-expanded={open}
          aria-haspopup={compact ? 'dialog' : undefined}
          onClick={() => setOpen(!open)}
        />,
        trigger,
      )}
      {open &&
        (compact ? (
          <Drawer
            anchor="right"
            open
            onClose={close}
            disableRestoreFocus
            transitionDuration={still ? 0 : undefined}
            slotProps={{
              paper: {
                role: 'dialog',
                'aria-label': 'On this page',
                'aria-modal': true,
                sx: { width: learnerLayout.drawerWidth },
              },
            }}
          >
            {links}
          </Drawer>
        ) : (
          createPortal(links, panel)
        ))}
    </>
  );
}
