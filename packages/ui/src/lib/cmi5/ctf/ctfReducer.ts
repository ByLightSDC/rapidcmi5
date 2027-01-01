import { createSlice, PayloadAction } from '@reduxjs/toolkit';

import { AnswerType, CTFState } from '@rapid-cmi5/cmi5-build-common';

export type CTFActivityState = {
  currentQuestion: number;
  currentAnswers: Record<string, AnswerType>;
  currentGrades: Record<string, 0 | 1>;
  score: number;
  submitted: boolean;
};

interface State {
  auCTF: CTFActivityState;
}

const initialState: CTFActivityState = {
  currentQuestion: 0,
  currentAnswers: {},
  currentGrades: {},
  score: 0,
  submitted: false,
};

export function flagAccuracy(correct: number, questionCount: number) {
  return questionCount ? Math.round((correct / questionCount) * 1000) / 10 : 0;
}

export const ctfSlice = createSlice({
  name: 'auCTF',
  initialState,
  reducers: {
    hydrateCTFActivity: (state, action: PayloadAction<CTFState>) => {
      state.currentQuestion = action.payload.currentQuestion;
      state.currentAnswers = action.payload.answers;
      state.currentGrades = action.payload.grades;
      state.score = action.payload.score;
      state.submitted = action.payload.submitted;
    },
    setCurrentCTFQuestion: (state, action: PayloadAction<number>) => {
      state.currentQuestion = action.payload;
    },
    setCurrentCTFAnswer: (state, action: PayloadAction<AnswerType>) => {
      if (state.currentAnswers[state.currentQuestion] !== action.payload) {
        state.submitted = false;
        delete state.currentGrades[state.currentQuestion];
        state.currentAnswers[state.currentQuestion] = action.payload;
      }
    },
    setCurrentCTFGrade: (state, action) => {
      state.currentGrades[state.currentQuestion] = action.payload;
    },
    setCTFScore: (state, action) => {
      state.score = action.payload;
      state.submitted = true;
    },
    resetCTFActivity: (state) => {
      state.currentQuestion = 0;
      state.currentGrades = {};
      state.currentAnswers = {};
      state.score = 0;
      state.submitted = false;
    },
  },
});

export function getAllCTFAnswers(state: State): AnswerType[] {
  return Object.entries(state.auCTF.currentAnswers).reduce<AnswerType[]>(
    (answers, [index, answer]) => {
      answers[Number(index)] = answer;
      return answers;
    },
    [],
  );
}

export function getCTFGrades(state: State): Record<string, 0 | 1> {
  return state.auCTF.currentGrades;
}

export function getCTFScore(state: State): number {
  return state.auCTF.score;
}

export function getCTFSubmitted(state: State): boolean {
  return state.auCTF.submitted;
}

// Action creators are generated for each case reducer function
export const {
  hydrateCTFActivity,
  setCurrentCTFQuestion,
  setCurrentCTFAnswer,
  setCurrentCTFGrade,
  setCTFScore,
  resetCTFActivity,
} = ctfSlice.actions;

export const currentAnswers = (state: State) => state.auCTF.currentAnswers;
export const getCurrentQuestion = (state: State): number =>
  state.auCTF.currentQuestion;

export const ctfReducer = ctfSlice.reducer;
