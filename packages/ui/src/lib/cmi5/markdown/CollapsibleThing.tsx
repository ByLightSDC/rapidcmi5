import Box from '@mui/material/Box';
import React, {
  ReactElement,
  ReactNode,
  useEffect,
  useId,
  useState,
} from 'react';

import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Divider,
  Typography,
} from '@mui/material';

import { ChevronDown } from 'lucide-react';
import { controlSizes } from '../../styles/theme/controls';
import {
  getAdmonitionColor,
  getAdmonitionHexColor,
  getAdmonitionIcon,
} from './components/AdmonitionStyles';
import { AdmonitionTypeEnum } from '@rapid-cmi5/cmi5-build-common';
import { linkOnFill } from '../../styles/theme/adapters';

/**
 * What the owner of a rendered text remembers for its blocks. Each block that opens
 * takes the next number and keeps its open state under that number.
 */
export interface LookupState {
  current: {
    accordions: number;
    slideWidth?: string;
    [key: string]: unknown;
  };
}

/**
 * Admonition
 * This react component mirrors features from the MkDocs Material plugin
 * https://squidfunk.github.io/mkdocs-material/reference/admonitions/
 * @param param0
 * @returns
 */
export default function CollapsibleThing({
  admonitionType,
  children,
  keyPrefix = 'accordion',
  lookupState,
  defaultOpen = false,
}: {
  admonitionType: string;
  children: any;
  keyPrefix: string;
  lookupState: LookupState;
  defaultOpen?: boolean;
}) {
  const [adColor, setAdColor] = useState<
    | 'info'
    | 'disabled'
    | 'action'
    | 'inherit'
    | 'success'
    | 'warning'
    | 'error'
    | 'primary'
    | 'secondary'
  >('info');
  const [adHexColor, setAdHexColor] = useState<string>('');
  const [adType, setAdType] = useState<AdmonitionTypeEnum>(
    AdmonitionTypeEnum.note,
  );
  const [isExpanded, setIsExpanded] = useState(defaultOpen);
  const [title, setTitle] = useState<React.ReactNode>('');
  const [content, setContent] = useState<any>(undefined);
  const [myKey, setMyKey] = useState<string>();
  const id = useId();
  // illustrates the issue const [isExpanded, setIsExpanded] = useState(false);

  /**
   * Stores expanded state in look up
   */
  const handleAccordionChange = () => {
    if (myKey) {
      const isOpen = !lookupState.current[myKey];
      lookupState.current[myKey] = isOpen;
      setIsExpanded(isOpen);
    }
  };

  /**
   * UE initializes expanded state vars
   * Resets key counter on unmount
   */
  useEffect(() => {
    lookupState.current.accordions = lookupState.current.accordions + 1;
    const newKey = `${keyPrefix}${lookupState.current.accordions}`;
    setMyKey(newKey);

    if (Object.prototype.hasOwnProperty.call(lookupState.current, newKey)) {
      setIsExpanded(Boolean(lookupState.current[newKey]));
    } else {
      lookupState.current[newKey] = defaultOpen;
    }

    try {
      const adType: AdmonitionTypeEnum =
        AdmonitionTypeEnum[admonitionType as keyof typeof AdmonitionTypeEnum];
      setAdType(adType);
      setAdColor(getAdmonitionColor(adType));
      setAdHexColor(getAdmonitionHexColor(adType));
    } catch (e) {
      // A failed lookup leaves the admonition type and colors unchanged.
    }

    return () => {
      lookupState.current.accordions = 0;
    };
  }, []);

  /**
   * UE parses content and title
   */
  useEffect(() => {
    const contentChildren: React.ReactNode[] = [];
    React.Children.forEach(children, (child) => {
      if (React.isValidElement(child)) {
        const element = child as ReactElement<{
          className?: string;
          children?: ReactNode;
        }>;
        if (element.props.className?.includes('collapsible-title')) {
          setTitle(element.props.children);
        } else {
          contentChildren.push(child);
        }
      } else {
        contentChildren.push(child);
      }
    });
    setContent(contentChildren);
  }, [children]);

  return (
    <Accordion
      slots={{ heading: 'div' }}
      key={myKey}
      defaultExpanded={defaultOpen}
      expanded={isExpanded}
      onChange={handleAccordionChange}
      style={{ margin: '1em 0' }}
      variant="outlined"
      sx={(theme) => ({
        borderColor: adHexColor || adColor,
        borderStyle: 'solid',
        borderRadius: 2,
        borderWidth: 1,
        ...linkOnFill(theme.palette.background.paper),
      })}
    >
      <AccordionSummary
        id={`${id}-title`}
        aria-controls={`${id}-content`}
        expandIcon={
          <Box
            component={ChevronDown}
            aria-hidden
            size={controlSizes.icon}
            sx={{
              color:
                adHexColor ||
                (adColor === 'inherit' ? adColor : `${adColor}.main`),
            }}
          />
        }
      >
        {getAdmonitionIcon(adType)}
        <Typography sx={{ marginLeft: 1.5 }}>{title}</Typography>
      </AccordionSummary>
      <Divider />
      <AccordionDetails>{content}</AccordionDetails>
    </Accordion>
  );
}
