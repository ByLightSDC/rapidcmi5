import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import storage from 'redux-persist/lib/storage';
import { resetPersistance } from '@rapid-cmi5/ui';

type tGlobalState = {
  lastAuthenticationSeconds: number;
};

//Defaults
export const initialState: tGlobalState = {
  lastAuthenticationSeconds: new Date().getTime() / 1000, // current time seconds
};

export const globalSlice = createSlice({
  name: 'global',
  initialState,
  extraReducers: (builder) =>
    builder.addCase(resetPersistance, () => {
      storage.removeItem('persist:root');
      return { ...initialState };
    }),
  reducers: {
    setlastAuthenticationSeconds: (state, action: PayloadAction<number>) => {
      state.lastAuthenticationSeconds = action.payload;
    },
  },
});

export default globalSlice.reducer;
