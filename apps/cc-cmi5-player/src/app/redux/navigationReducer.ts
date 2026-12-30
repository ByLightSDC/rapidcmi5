import { createSlice } from '@reduxjs/toolkit';
import { RootState } from './store';

type tNavigationState = {
  activeTab: number;
  /** Whether another slide was opened since the lesson began to load, also after a return. */
  hasChangedTab: boolean;
};

//Defaults
export const initialState: tNavigationState = {
  activeTab: 0,
  hasChangedTab: false,
};

export const navigationSlice = createSlice({
  name: 'navigation',
  initialState,
  reducers: {
    startNavigation: (state) => {
      state.hasChangedTab = false;
    },
    setActiveTab: (state, action) => {
      if (action.payload !== state.activeTab) state.hasChangedTab = true;
      state.activeTab = action.payload;
    },
  },
});

// Action creators are generated for each case reducer function
export const { setActiveTab, startNavigation } = navigationSlice.actions;

// The function below is called a selector and allows us to select a value from
// the state. Selectors can also be defined inline where they're used instead of
// in the slice file. For example: `useSelector((state: RootState) => state.counter.value)`
export const activeTabSel = (state: RootState) => state.navigation.activeTab;

export default navigationSlice.reducer;
