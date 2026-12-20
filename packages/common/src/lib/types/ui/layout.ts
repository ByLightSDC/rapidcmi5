import { CSSProperties } from 'react';

export type OuterStyle = {
  'data-block-override': NonNullable<unknown>;
  style: Partial<CSSProperties>;
};
