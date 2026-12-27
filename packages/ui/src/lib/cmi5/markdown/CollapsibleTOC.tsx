import {
  Accordion,
  AccordionSummary,
  Typography,
  AccordionDetails,
} from '@mui/material';
import TocIcon from '@mui/icons-material/Toc';
import { useEffect, useId, useState } from 'react';
import type { LookupState } from './CollapsibleThing';

export default function CollapsibleTOC({
  children,
  lookupState,
  slideNumber,
}: {
  children: any;
  lookupState: LookupState;
  slideNumber: number;
}) {
  const [number, setNumber] = useState(1);
  const [isExpanded, setIsExpanded] = useState(false);
  const id = useId();

  const getKey = (own: number) => `toc-${slideNumber}-${own}`;
  const name = number > 1 ? `Table of Contents ${number}` : 'Table of Contents';

  /**
   * Stores expanded state in look up
   */
  const expand = (isOpen: boolean) => {
    lookupState.current[getKey(number)] = isOpen;
    setIsExpanded(isOpen);
  };

  /**
   * UE takes the next number and initializes expanded state
   * Resets number counter on unmount
   */
  useEffect(() => {
    const own = (lookupState.current.contents ?? 0) + 1;
    lookupState.current.contents = own;
    setNumber(own);
    setIsExpanded(Boolean(lookupState.current[getKey(own)]));

    return () => {
      lookupState.current.contents = 0;
    };
  }, []);

  return (
    <Accordion
      slots={{ heading: 'div' }}
      expanded={isExpanded}
      onChange={(_event, isOpen) => expand(isOpen)}
      className="text-sm"
      variant="outlined"
      sx={{
        overflow: 'auto',
        width: 'fit-content',
        maxWidth: '320px',
        '&, &.Mui-expanded': { margin: '1em 0 1em auto' },
        backgroundColor: '#21212580',
        borderColor: 'info',
        borderStyle: 'solid',
        borderRadius: 2,
        borderWidth: '1px',
      }}
    >
      <AccordionSummary
        id={`${id}-title`}
        aria-controls={`${id}-content`}
        aria-label={name}
        expandIcon={
          <TocIcon color="primary" sx={{ padding: '0px', margin: '0px' }} />
        }
      >
        {isExpanded && (
          <Typography align="center" sx={{ width: '100%', marginLeft: '12px' }}>
            {name}
          </Typography>
        )}
      </AccordionSummary>
      {isExpanded && (
        <AccordionDetails
          onClick={({ target }) => {
            if (target instanceof Element && target.closest('.toc-link')) {
              expand(false);
            }
          }}
        >
          {children}
        </AccordionDetails>
      )}
    </Accordion>
  );
}
