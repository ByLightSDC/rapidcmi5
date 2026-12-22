import { css, keyframes } from '@emotion/react';
import styled from '@emotion/styled';
import { Box } from '@mui/material';

export const Label = styled.div`
  color: red;
  padding: 17px;
  font-size: 13px;
`;

export const block = css`
  margin: 9px;
  background: blue;
  border-color: #123456;
`;

export const Panel = styled(Box)<{ extra: string }>`
  ${(props) => props.extra}
  border-radius: 3px;
  gap: ${(props) => props.extra};
`;

export const pop = keyframes`
  0% { transform: scale(0); opacity: 0; }
  100% { transform: scale(1); opacity: 1; }
`;
