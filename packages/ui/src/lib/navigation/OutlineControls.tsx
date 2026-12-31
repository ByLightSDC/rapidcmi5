import { styled } from '@mui/material/styles';

const NavigationButton = styled('button')`
  min-height: var(--row-height);
  background: transparent;
  border: none;
  cursor: pointer;

  &:hover {
    background: var(--rc-tint);
  }

  &:focus-visible {
    outline: var(--rc-focus-width) solid var(--rc-focus);
    outline-offset: calc(-1 * var(--rc-focus-width));
  }

  @media (pointer: coarse) {
    min-height: var(--rc-touch-height);
  }
`;

export const OutlineAddButton = styled(NavigationButton)`
  display: flex;
  align-items: center;
  gap: var(--rc-gap);
  --row-height: var(--rc-outline-height);
  padding: var(--rc-outline-inset) var(--rc-gap);
  margin-inline-start: var(--rc-gap);
  border-radius: var(--rc-control-radius);
  color: var(--rc-link);
  font: normal var(--rc-outline-text) / var(--rc-outline-number) var(--rc-ui);
`;

export const ContentsButton = styled(NavigationButton)`
  display: block;
  width: 100%;
  --row-height: var(--rc-contents-height);
  border-inline-start: var(--rc-focus-width) solid var(--rc-divider);
  color: inherit;
  font: inherit;
  line-height: var(--rc-contents-leading);
  letter-spacing: var(--rc-outline-tracking);
  padding: var(--rc-outline-inset) var(--rc-row);
  padding-inline-start: calc(var(--rc-row) + var(--rc-focus-width));
  text-align: start;
  overflow-wrap: anywhere;

  &:is(
      [data-level='h3'],
      [data-level='h4'],
      [data-level='h5'],
      [data-level='h6']
    ) {
    padding-inline-start: var(--rc-page-pad);
  }

  &[aria-current] {
    border-color: var(--rc-link);
    color: var(--rc-link);
    font-weight: var(--rc-heading-weight);
  }
`;
