import { Cell } from '@mdxeditor/editor';
import { createCommand } from 'lexical';
import { FxGlobalSelection, RefreshFxHandler } from './types';

export const defaultFxColor = '#000000';
export const selFxNode$ = Cell<FxGlobalSelection | null>(null);
export const refreshDelay = 50;
export const refreshTextFx$ = Cell<RefreshFxHandler | null>(null);

export const showTextFx$ = Cell<boolean>(true);

export const CHANGE_TEXT_FX = createCommand();
