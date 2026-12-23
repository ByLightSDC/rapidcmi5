import { createSlice, PayloadAction, Slice } from '@reduxjs/toolkit';

export type tCommonAppTransState = {
  appHeaderVisible: boolean;
  breadCrumbVisible: boolean;
};

interface State {
  commonAppTrans: tCommonAppTransState;
}

//Defaults
export const initialCommonAppTransState: tCommonAppTransState = {
  appHeaderVisible: true,
  breadCrumbVisible: true,
};

export const commonAppTransSlice: Slice = createSlice({
  name: 'commonAppTrans',
  initialState: initialCommonAppTransState,

  reducers: {
    setAppHeaderVisible: (state, action: PayloadAction<boolean>) => {
      state.appHeaderVisible = action.payload;
    },
    setBreadCrumbVisible: (state, action: PayloadAction<boolean>) => {
      state.breadCrumbVisible = action.payload;
    },
  },
});

// export actions to dispatch from components
export const { setAppHeaderVisible, setBreadCrumbVisible } =
  commonAppTransSlice.actions;

// The function below is called a selector and allows us to select a value from
// the state. Selectors can also be defined inline where they're used instead of
// in the slice file. For example: `useSelector((state: RootState) => state.counter.value)`
export const appHeaderVisible = (state: State) =>
  state.commonAppTrans.appHeaderVisible;
export const breadCrumbVisible = (state: State) =>
  state.commonAppTrans.breadCrumbVisible;

export const commonAppTransReducer = commonAppTransSlice.reducer;
