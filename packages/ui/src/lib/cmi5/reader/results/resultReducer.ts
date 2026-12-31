import type { ToasterProps } from '../../../utility/useToaster';
import { createSlice, PayloadAction } from '@reduxjs/toolkit';

export interface UnitResultActivity {
  id: string;
  title: string;
  slideLabel: string;
  scoreLabel: string;
}

export interface UnitResult {
  outcome: 'completed' | 'passed';
  auTitle: string;
  gradePercent?: number;
  scoredActivityCount: number;
  activities: UnitResultActivity[];
}

type ActivityToast = ToasterProps & { activityKey: string };

interface QueuedProgressToast {
  id: number;
  toast: ActivityToast;
}

export interface ProgressNotificationState {
  toastQueue: QueuedProgressToast[];
  nextToastId: number;
  attempts: Record<string, number>;
  unitResult: UnitResult | null;
}

export const initialState: ProgressNotificationState = {
  toastQueue: [],
  nextToastId: 1,
  attempts: {},
  unitResult: null,
};

export const progressNotificationSlice = createSlice({
  name: 'progressNotification',
  initialState,
  reducers: {
    dismissResult: (state, { payload: key }: PayloadAction<string>) => {
      state.attempts[key] = (state.attempts[key] ?? 0) + 1;
      state.toastQueue = state.toastQueue.filter(
        ({ toast }) => toast.activityKey !== key,
      );
    },
    queueProgressToast: (state, action: PayloadAction<ActivityToast>) => {
      state.toastQueue.push({ id: state.nextToastId++, toast: action.payload });
    },
    removeProgressToast: (state, action: PayloadAction<number>) => {
      if (state.toastQueue[0]?.id === action.payload) {
        state.toastQueue.shift();
      }
    },
    setUnitResult: (state, action: PayloadAction<UnitResult>) => {
      state.unitResult = action.payload;
    },
    clearUnitResult: (state) => {
      state.unitResult = null;
    },
  },
});

export const {
  queueProgressToast,
  dismissResult,
  removeProgressToast,
  setUnitResult,
  clearUnitResult,
} = progressNotificationSlice.actions;

/** Every host keeps the results under this name in its store. */
type RootState = { progressNotification: ProgressNotificationState };

export const resultAttemptsSel = (state: RootState) =>
  state.progressNotification.attempts;
export const nextProgressToastSel = (state: RootState) =>
  state.progressNotification.toastQueue[0] ?? null;
export const unitResultSel = (state: RootState) =>
  state.progressNotification.unitResult;

export default progressNotificationSlice.reducer;
