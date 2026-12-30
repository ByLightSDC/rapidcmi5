import { contentsLayout } from '../../styles/theme/blocks';
import {
  Accordion,
  AccordionSummary,
  Typography,
  AccordionDetails,
} from '@mui/material';
import { List } from 'lucide-react';
import { controlSizes } from '../../styles/theme/controls';
import { useId, useState } from 'react';

/**
 * A table of contents that opens. Its content comes into the page when it is first
 * opened, because a text effect measures its text at once. It stays there when the table
 * is closed, so that each block inside keeps its own state.
 * @param number The place of this one among the tables of contents of the text.
 */
export default function CollapsibleTOC({
  children,
  number,
}: {
  children: any;
  number: number;
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [wasOpened, setWasOpened] = useState(false);
  const id = useId();
  const name = number > 1 ? `Table of Contents ${number}` : 'Table of Contents';

  return (
    <Accordion
      slots={{ heading: 'div' }}
      expanded={isExpanded}
      onChange={(_event, isOpen) => {
        setIsExpanded(isOpen);
        setWasOpened(true);
      }}
      className="text-sm"
      variant="outlined"
      sx={{
        overflow: 'auto',
        width: 'fit-content',
        maxWidth: contentsLayout.maxWidth,
        '&, &.Mui-expanded': { margin: '1em 0 1em auto' },
        backgroundColor: contentsLayout.background,
        borderColor: 'info',
        borderStyle: 'solid',
        borderRadius: 2,
        borderWidth: 1,
      }}
    >
      <AccordionSummary
        id={`${id}-title`}
        aria-controls={`${id}-content`}
        aria-label={name}
        expandIcon={
          <List aria-hidden size={controlSizes.icon} color="var(--rc-link)" />
        }
      >
        {isExpanded && (
          <Typography align="center" sx={{ width: '100%', marginLeft: 1.5 }}>
            {name}
          </Typography>
        )}
      </AccordionSummary>
      {wasOpened && (
        <AccordionDetails
          data-toc-content
          // Hidden content takes no width, and the closed block is as small as its icon.
          hidden={!isExpanded}
          onClick={({ target, currentTarget }) => {
            const link =
              target instanceof Element && target.closest('.toc-link');
            // A link belongs to the nearest list around it.
            if (link && link.closest('[data-toc-content]') === currentTarget) {
              setIsExpanded(false);
            }
          }}
        >
          {children}
        </AccordionDetails>
      )}
    </Accordion>
  );
}
