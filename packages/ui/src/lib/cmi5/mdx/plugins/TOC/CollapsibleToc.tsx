import { contentsLayout } from '../../../../styles/theme/blocks';
import { productTokens } from '../../../../styles/theme/tokens';
import { MouseEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  Accordion,
  AccordionSummary,
  Typography,
  AccordionDetails,
  useTheme,
  Tooltip,
  Stack,
  IconButton,
  alpha,
  Box,
} from '@mui/material';
import { List, X } from 'lucide-react';
import { controlSizes } from '../../../../styles/theme/controls';
import { TableOfContentsEntry } from './TocPlugin';

import { toolbarRect$ } from '../toolbar/vars';
import { useSignalEffect } from '@preact/signals-react';

/**
 * TOCComponent (Table of Contents Component)
 *
 * Renders a collapsible, floating Table of Contents panel for an MDXEditor document.
 * Each entry in the `tocEntries` array is rendered as a clickable anchor link that
 * navigates to the corresponding heading in the document. The panel auto-collapses
 * when the TOC entries change (e.g. when switching documents or editing headings).
 *
 * Props:
 * - tocEntries: Array of tuples representing TOC entries. Each entry has the form:
 *   [key: NodeKey, text: string, tag: HeadingTagType, id: string]
 *   where:
 *     - key: Unique Lexical node key
 *     - text: Heading text
 *     - tag: Heading tag (e.g., 'h1', 'h2', etc.)
 *     - id: Unique string used for anchor navigation
 * - editor: Reference to the Lexical editor instance (currently unused but reserved for future interaction)
 * - topOffSet: Optional number to adjust the vertical position of the TOC container
 *
 * Intended Behavior:
 * - Renders a MUI Accordion positioned absolutely in the top-right corner of the page.
 * - Automatically resets the accordion's expanded state when `tocEntries` changes. (You add a header in edit more, or you naviagate to a new slide)
 * - On click of a TOC link, navigates to the corresponding anchor. The panel stays open so
 *   several sections can be visited in a row; the section in view is marked in the list.
 *
 */
export const TOCComponent = ({
  tocEntries,
  editor,
  defaultTopOffset = 0,
}: {
  tocEntries: Array<TableOfContentsEntry>;
  editor: any;
  defaultTopOffset?: number;
}) => {
  const [topPosition, setTopPosition] = useState<number>(defaultTopOffset);

  const [isExpanded, setIsExpanded] = useState(false);

  const [basePath, setBasePath] = useState<string>(
    window.location.pathname + window.location.search,
  );
  const theme = useTheme();
  const summaryRef = useRef<HTMLDivElement>(null);

  const toggleExpanded = () => {
    setIsExpanded((prev) => !prev);
  };

  useEffect(() => {
    setBasePath(window.location.pathname + window.location.search);
  }, [window.location.pathname, window.location.search]);

  useEffect(() => {
    setIsExpanded(false);
  }, [tocEntries]);

  /**
   * While the panel is open, work out which heading the reader is in: the last
   * heading whose top has passed the upper part of the window. Scroll events do
   * not bubble, so the listener is registered in the capture phase to hear the
   * slide's own scroll container.
   */
  const [activeId, setActiveId] = useState<string>('');
  useEffect(() => {
    if (!isExpanded) {
      return;
    }
    const updateActiveHeading = () => {
      let current = '';
      for (const entry of tocEntries) {
        const heading = document.getElementById(entry[3]);
        if (heading && heading.getBoundingClientRect().top <= 140) {
          current = entry[3];
        }
      }
      if (current === '' && tocEntries.length > 0) {
        current = tocEntries[0][3];
      }
      setActiveId(current);
    };
    updateActiveHeading();
    document.addEventListener('scroll', updateActiveHeading, true);
    return () => {
      document.removeEventListener('scroll', updateActiveHeading, true);
    };
  }, [isExpanded, tocEntries]);

  const scrollToHeading = (
    event: MouseEvent<HTMLAnchorElement>,
    id: string,
  ) => {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    const heading = document.getElementById(id);
    if (!heading) {
      return;
    }
    event.preventDefault();
    const reduceMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    heading.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'start',
    });
    // The keyboard and a screen reader go on from the section. In an open editor the
    // focus belongs to the text, not to one heading.
    if (!heading.isContentEditable) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    // The heading is tinted in the brand colour for a moment, so the eye finds
    // it. The tint starts a little late so that it is still strong when the
    // scroll arrives.
    if (!reduceMotion) {
      heading.animate(
        [
          { backgroundColor: alpha(theme.palette.primary.main, 0.2) },
          { backgroundColor: 'transparent' },
        ],
        { duration: 1800, delay: 300, easing: 'ease-out' },
      );
    }
  };

  /**
   * Listen for toolbar rect changed and set TOC button top
   */
  useSignalEffect(() => {
    const rect = toolbarRect$.value;
    setTopPosition(rect?.bottom || defaultTopOffset);
  });

  const portalTarget = document.getElementById('toc-portal-target');

  const toc = (
    <nav aria-label="Table of Contents">
      <Accordion
        slots={{ heading: 'div' }}
        expanded={isExpanded}
        onChange={toggleExpanded}
        key="TOC"
        variant="outlined"
        sx={{
          zIndex: (theme) => theme.zIndex.appBar + 2,
          // Open, the panel is a floating card only as tall as its list, up to 70%
          // of the slide. A fixed height left a tall empty slab over the page.
          maxHeight: isExpanded ? '70%' : undefined,
          overflow: 'auto',
          position: 'absolute',
          right: 24,
          top: topPosition,
          width: isExpanded ? contentsLayout.width : undefined,
          maxWidth: contentsLayout.maxWidth,
          backgroundColor: isExpanded ? 'background.paper' : 'transparent',
          borderStyle: isExpanded ? 'solid' : 'none',
          borderWidth: 1,
          borderColor: 'divider',
          borderRadius: 'var(--rc-control-radius)',
          boxShadow: isExpanded ? 3 : 'none',
          // The slide text has its own font; the panel is part of the player's
          // controls, so it uses the theme font and not the browser default.
          fontFamily: theme.typography.fontFamily,
          minHeight: 0,
          px: 0.5,
          py: isExpanded ? 1 : 0.5,
          margin: 0,
          marginTop: 2,
        }}
      >
        <AccordionSummary
          ref={summaryRef}
          aria-label={
            isExpanded ? 'Table of Contents' : 'Open Table of Contents'
          }
          sx={{
            zIndex: (theme) => theme.zIndex.appBar + 2,
            padding: 0,
            margin: 0,
            minHeight: 0,
            maxHeight: contentsLayout.toggle,
            borderRadius: isExpanded ? 0 : 8, //hack to avoid extra vertical space below Table of Contents
            '& .MuiAccordionSummary-content': { margin: 0 },
          }}
          expandIcon={
            isExpanded ? null : (
              <Tooltip title="On this page">
                <span>
                  <Box
                    aria-hidden="true"
                    sx={{
                      display: 'flex',
                      justifyContent: 'center',
                      alignItems: 'center',
                      width: contentsLayout.toggle,
                      height: contentsLayout.toggle,
                      boxSizing: 'border-box',
                      backgroundColor: 'background.paper',
                      border: 1,
                      borderColor: 'divider',
                      borderRadius: 'var(--rc-control-radius)',
                      color: 'text.secondary',
                      fontSize: controlSizes.icon,
                      transition:
                        'color 150ms ease, background-color 150ms ease, border-color 150ms ease',
                      '&:hover': {
                        color: 'primary.main',
                        borderColor: 'primary.main',
                        backgroundColor: 'action.hover',
                      },
                    }}
                  >
                    <List aria-hidden size={controlSizes.icon} />
                  </Box>
                </span>
              </Tooltip>
            )
          }
        >
          {isExpanded && (
            <Stack
              direction="row"
              sx={{
                marginLeft: 1.5,
                marginRight: 0.5,
                width: '100%',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Typography
                component="span"
                color="text.secondary"
                sx={{
                  width: '100%',
                  fontSize: contentsLayout.countSize,
                  fontWeight: 600,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                }}
              >
                On this page
              </Typography>
              <IconButton
                size="small"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsExpanded(false);
                  // This button goes away, so the focus returns to the one that opened it.
                  summaryRef.current?.focus();
                }}
                aria-label="Close Table of Contents"
              >
                <X aria-hidden size={controlSizes.icon} />
              </IconButton>
            </Stack>
          )}
        </AccordionSummary>
        {isExpanded && (
          <AccordionDetails
            sx={{
              padding: 0,
              margin: 0,
              marginTop: 0.5,
            }}
          >
            <ul
              role="list"
              style={{
                // A thin rule runs down the left of the list; the current section
                // replaces its part of the rule with a heavier, coloured one.
                margin: contentsLayout.listMargin,
                padding: 0,
                listStyle: 'none',
                borderLeftStyle: 'solid',
                borderLeftWidth: 1,
                borderLeftColor: theme.palette.divider,
              }}
            >
              {tocEntries.map(([key, text, tag, id]) => (
                <Box
                  component="li"
                  key={key}
                  sx={{
                    marginLeft: -0.125,
                    borderLeft: 2,
                    borderLeftColor:
                      id === activeId ? 'primary.main' : 'transparent',
                    borderRadius: contentsLayout.edge,
                    '&:hover': {
                      backgroundColor: 'action.hover',
                    },
                  }}
                >
                  <a
                    href={`${basePath}#${id}`}
                    onClick={(event) => scrollToHeading(event, id)}
                    style={{
                      // The page title is the top level; each level below it is
                      // indented and the top level is slightly heavier.
                      padding: contentsLayout.rowPadding,
                      paddingLeft:
                        contentsLayout.firstIndent +
                        (parseInt(tag[1]) - 1) * productTokens.space.row,
                      fontSize: productTokens.font.size.tip,
                      lineHeight: 1.4,
                      fontWeight: id === activeId ? 600 : 400,
                      color:
                        id === activeId
                          ? theme.palette.text.primary
                          : theme.palette.text.secondary,
                      textDecoration: 'none',
                      display: 'block',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                    aria-current={id === activeId ? 'location' : undefined}
                  >
                    {text}
                  </a>
                </Box>
              ))}
            </ul>
          </AccordionDetails>
        )}
      </Accordion>
    </nav>
  );

  return portalTarget ? createPortal(toc, portalTarget) : toc;
};
