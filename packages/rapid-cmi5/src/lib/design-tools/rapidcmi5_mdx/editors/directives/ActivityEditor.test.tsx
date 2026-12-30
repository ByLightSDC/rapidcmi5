/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createTheme, ThemeProvider } from '@mui/material';
import { configureStore } from '@reduxjs/toolkit';
import { $createParagraphNode, $getRoot, createEditor } from 'lexical';
import type { LexicalEditor, LexicalNode } from 'lexical';
import { Provider } from 'react-redux';
import {
  ContentWidthEnum,
  RC5ActivityTypeEnum,
} from '@rapid-cmi5/cmi5-build-common';

import courseBuilderReducer, {
  initialStateCourseBuilder,
  reorderSlide,
  updateCourseData,
} from '../../../../state/store/courseBuilderReducer';
import { ActivityEditor } from './ActivityEditor';

const mockProps: Record<string, any> = {};
const mockUpdateMdastNode = jest.fn();
const mockSetBlockAppearanceOpen = jest.fn();
let mockIsPlayback = false;
let mockHasRealForm = false;

/** Stands in for a heavy child and records the props of its last render. */
function mockStub(name: string) {
  return (props: any) => {
    mockProps[name] = props;
    return <button data-testid={name} />;
  };
}

jest.mock('@mdxeditor/editor', () => ({
  // The block is not in the editor's own content here.
  $isDirectiveNode: () => false,
  rootEditor$: 'rootEditor',
  // The block is outside a slide editor, so its forms have no field.
  useCellValue: (cell: unknown) =>
    cell === 'rootEditor' ? null : mockIsPlayback,
  // The real updater merges onto the node of the render that created it.
  useMdastNodeUpdater: () => mockUpdateMdastNode,
}));
jest.mock('@rapid-cmi5/ui', () => ({
  // The real field capture, so that the real form below shares its context.
  ...jest.requireActual('../../../../../../../ui/src/lib/forms/autoSave'),
  ...jest.requireActual(
    '../../../../../../../ui/src/lib/cmi5/mdx/components/BlockProperties',
  ),
  ...jest.requireActual(
    '../../../../../../../ui/src/lib/cmi5/mdx/components/DeleteIconButton',
  ),

  ...jest.requireActual('../../../../../../../ui/src/lib/cmi5/LabPlayback'),
  AuCTF: mockStub('AuCTF'),
  AuQuiz: mockStub('AuQuiz'),
  BlockAppearanceForm: mockStub('BlockAppearanceForm'),
  removeBlock: ({ parentEditor, lexicalNode }: any) =>
    parentEditor.update(() => lexicalNode.remove()),
  BlockTools: ({ children }: { children: React.ReactNode }) => children,
  CodeRunner: mockStub('CodeRunner'),
  FormCrudType: { edit: 'edit', view: 'view', preview: 'preview' },
  debugLog: jest.fn(),
  debugLogError: jest.fn(),
  defaultCourseData: { blocks: [] },
  jsonFormatSpaces: 2,
  maxFormWidths: {},
  resetPersistance: Object.assign(() => ({ type: 'reset' }), { type: 'reset' }),
  useCoursePresentation: () => ({}),
  useLessonStyles: () => ({
    setBlockAppearanceOpen: mockSetBlockAppearanceOpen,
    setContentWidth: jest.fn(),
  }),
  useTimeStampUUID: () => ({ generateId: () => 'generated-id' }),
}));
// The labs of the lesson come from the slide editor, which is not here.
jest.mock('../../../../features/scenarios/useLessonLabs', () => ({
  useLessonLabs: () => ({ individual: 1, team: 0 }),
}));
jest.mock('../../../../state/course/useAuContext', () => ({
  useAuContext: () => ({}),
}));
jest.mock('../../../../features/codeRunner/components/CodeRunnerForm', () => ({
  CodeRunnerForm: mockStub('CodeRunnerForm'),
}));
jest.mock('../../../../features/quiz/components/QuizForm', () => {
  const Stub = mockStub('QuizForm');
  const { MiniForm } = jest.requireActual(
    '../../../../../../../ui/src/lib/forms/MiniForm',
  );
  const { FormControlUIProvider } = jest.requireActual(
    '../../../../../../../ui/src/lib/forms/FormControlUIContext',
  );
  const { object } = jest.requireActual('yup');
  const validationSchema = object().shape({});
  return {
    // The shared form brings the real autosave timer.
    QuizForm: (props: any) =>
      mockHasRealForm ? (
        <FormControlUIProvider>
          <MiniForm
            dataCache={props.defaultFormData}
            doAction={(data: any) => props.onSave('Quiz', data)}
            getFormFields={({ register }: any) => (
              <input aria-label="Title" {...register('title')} />
            )}
            shouldAutoSave={true}
            shouldDisplaySave={false}
            validationSchema={validationSchema}
          />
        </FormControlUIProvider>
      ) : (
        <Stub {...props} />
      ),
  };
});
jest.mock(
  '../../../../features/scenarios/components/forms/ScenarioActivityForm',
  () => ({
    ScenarioActivityForm: (props: any) => {
      mockProps['ScenarioActivityForm'] = props;
      return <div data-testid="ScenarioActivityForm">{props.contextMenu}</div>;
    },
  }),
);
jest.mock('./DownloadFilesForm', () => ({
  DownloadFilesForm: mockStub('DownloadFilesForm'),
}));
jest.mock('./ScenarioMock', () => ({
  __esModule: true,
  default: mockStub('ScenarioMock'),
}));

const theme = createTheme({ activity: { backgroundColor: '#fff' } } as any);

const A = { rc5id: 'id-1', title: 'A', questions: [] };
const B = { rc5id: 'id-1', title: 'B', questions: [] };

const codeChild = (json: any) => ({
  type: 'code',
  lang: 'json',
  value: JSON.stringify(json),
});

const directive = (name: string, json: any, attributes = {}) => ({
  type: 'containerDirective',
  name,
  attributes,
  children: [codeChild(json)],
});

const lesson = (dirPath: string) => ({
  auName: dirPath,
  dirPath,
  slides: ['one', 'two'].map((name) => ({
    slideTitle: name,
    content: name,
    filepath: `${dirPath}/${name}.md`,
  })),
});

const courseData: any = {
  blocks: [
    { blockName: 'block', aus: [lesson('course/a'), lesson('course/b')] },
  ],
};

const createStore = () =>
  configureStore({
    reducer: { courseBuilder: courseBuilderReducer },
    preloadedState: {
      courseBuilder: { ...initialStateCourseBuilder, courseData },
    },
  });

describe('ActivityEditor', () => {
  let store: ReturnType<typeof createStore>;
  let parentEditor: LexicalEditor;
  let lexicalNode: LexicalNode;

  const element = (mdastNode: any) => {
    const props: any = { descriptor: {}, lexicalNode, mdastNode, parentEditor };
    return (
      <Provider store={store}>
        <ThemeProvider theme={theme}>
          <ActivityEditor {...props} />
        </ThemeProvider>
      </Provider>
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockProps).forEach((name) => delete mockProps[name]);
    mockIsPlayback = false;
    mockHasRealForm = false;
    store = createStore();
    // The block is a paragraph in a real editor, so that it can be removed.
    parentEditor = createEditor({
      onError: (error) => {
        throw error;
      },
    });
    parentEditor.update(
      () => {
        lexicalNode = $createParagraphNode();
        $getRoot().append(lexicalNode);
      },
      { discrete: true },
    );
  });

  describe('content width', () => {
    it('keeps the content and the attributes saved after the first render', () => {
      const { rerender } = render(element(directive('quiz', A)));
      rerender(element(directive('quiz', B, { other: 'kept' })));

      act(() => {
        mockProps['BlockAppearanceForm'].onSave(ContentWidthEnum.Small);
      });

      expect(mockUpdateMdastNode).toHaveBeenCalledTimes(1);
      expect(mockUpdateMdastNode).toHaveBeenCalledWith(
        directive('quiz', B, {
          other: 'kept',
          contentWidth: ContentWidthEnum.Small,
        }),
      );
    });

    it('removes only the width when the block inherits it again', () => {
      const { rerender } = render(element(directive('quiz', A)));
      rerender(
        element(directive('quiz', B, { other: 'kept', contentWidth: 'small' })),
      );

      act(() => {
        mockProps['BlockAppearanceForm'].onSave(undefined);
      });

      expect(mockUpdateMdastNode).toHaveBeenCalledWith(
        directive('quiz', B, { other: 'kept' }),
      );
    });
  });

  it('explains how to repair unreadable JSON in both modes and allows deletion in edit mode', () => {
    const activity = directive('quiz', A);
    activity.children[0].value = '{"title":';
    const { rerender } = render(element(activity));
    const message = /activity could not be read.*Edit Markdown/i;
    expect(screen.getByRole('alert').textContent).toMatch(message);
    expect(screen.getByRole('button', { name: 'delete' })).toBeTruthy();

    mockIsPlayback = true;
    rerender(element(activity));
    expect(screen.getByRole('alert').textContent).toMatch(message);
    expect(screen.queryByRole('button', { name: 'delete' })).toBeNull();

    mockIsPlayback = false;
    rerender(element(activity));
    fireEvent.click(screen.getByRole('button', { name: 'delete' }));
    expect(parentEditor.read(() => lexicalNode.isAttached())).toBe(false);
  });

  describe('preview', () => {
    it('shows Delete only in edit mode for a block mounted in Preview', () => {
      const activity = directive('scenario', { name: 'Scenario' });
      mockIsPlayback = true;
      const { rerender } = render(element(activity));
      expect(
        screen.queryByRole('button', { name: 'More block actions' }),
      ).toBeNull();

      mockIsPlayback = false;
      rerender(element(activity));
      expect(
        screen.getByRole('button', { name: 'More block actions' }),
      ).toBeTruthy();

      mockIsPlayback = true;
      rerender(element(activity));
      expect(
        screen.queryByRole('button', { name: 'More block actions' }),
      ).toBeNull();
    });

    it.each([
      ['quiz', 'QuizForm', 'AuQuiz', 'content'],
      ['ctf', 'QuizForm', 'AuCTF', 'content'],
      ['codeRunner', 'CodeRunnerForm', 'CodeRunner', 'content'],
      ['download', 'DownloadFilesForm', 'DownloadFilesForm', 'defaultFormData'],
    ])(
      'shows the saved %s and loads its form from it afterwards',
      (name, form, preview, previewProp) => {
        const a = { ...A, questions: [{ question: 'A' }] };
        const b = { ...B, questions: [{ question: 'B' }] };
        const { rerender } = render(element(directive(name, a)));
        const firstFormData = mockProps[form].defaultFormData;
        expect(firstFormData).toEqual(a);

        // A save must not reset the form that the author is typing in.
        rerender(element(directive(name, b)));
        expect(mockProps[form].defaultFormData).toBe(firstFormData);

        mockIsPlayback = true;
        rerender(element(directive(name, b)));
        expect(mockProps[preview][previewProp]).toEqual(b);

        mockIsPlayback = false;
        rerender(element(directive(name, b)));
        expect(mockProps[form].defaultFormData).toEqual(b);
      },
    );

    it('shows content that is saved while the preview is already open', () => {
      const { rerender } = render(element(directive('quiz', A)));
      mockIsPlayback = true;
      rerender(element(directive('quiz', A)));
      rerender(element(directive('quiz', B)));

      expect(mockProps['AuQuiz'].content).toEqual(B);
    });

    it('keeps the same content object while the saved text is unchanged', () => {
      mockIsPlayback = true;
      const { rerender } = render(element(directive('quiz', A)));
      const content = mockProps['AuQuiz'].content;
      rerender(element(directive('quiz', A)));

      expect(mockProps['AuQuiz'].content).toBe(content);
    });

    it('reads content saved as a paragraph by older versions', () => {
      mockIsPlayback = true;
      const text = { type: 'text', value: JSON.stringify(A) };
      render(
        element({
          ...directive('quiz', A),
          children: [{ type: 'paragraph', children: [text] }],
        }),
      );

      expect(mockProps['AuQuiz'].content).toEqual(A);
    });

    it.each([
      {},
      { questions: null },
      { questions: 'none' },
      { questions: [] },
    ])('shows the empty state for a CTF with %j', (json) => {
      mockIsPlayback = true;
      render(element(directive('ctf', json)));

      expect(screen.getByText('CTF has no questions.')).toBeTruthy();
    });
  });

  it('previews an empty optional lab without a console and still allows setup', () => {
    const lab = directive('scenario', {
      name: '',
      uuid: '',
      moveOnCriteria: 'not-applicable',
    });
    mockIsPlayback = true;
    const { rerender } = render(element(lab));
    expect(screen.getByRole('status').textContent).toBe(
      'No lab service is connected.',
    );
    expect(screen.queryByTestId('ScenarioMock')).toBeNull();
    mockIsPlayback = false;
    rerender(element(lab));
    expect(screen.getByTestId('ScenarioActivityForm')).toBeTruthy();
  });

  describe('saving a scenario', () => {
    const scenario = { rc5id: 'id-1', uuid: 'uuid-1', name: 'Scenario' };
    const reference = { uuid: 'uuid-1', name: 'Scenario' };

    const save = (activity = RC5ActivityTypeEnum.scenario) =>
      act(() => {
        mockProps['ScenarioActivityForm'].onSave(activity, scenario);
      });

    /** Saves and expects that neither the store nor the node was written. */
    const expectNothingSaved = (activity?: RC5ActivityTypeEnum) => {
      const before = store.getState();
      save(activity);
      expect(store.getState()).toBe(before);
      expect(mockUpdateMdastNode).not.toHaveBeenCalled();
    };

    const expectSaved = () => {
      save();
      expect(store.getState().courseBuilder.scenario).toEqual(reference);
      expect(mockUpdateMdastNode).toHaveBeenCalledTimes(1);
    };

    beforeEach(() => {
      render(element(directive('scenario', scenario)));
    });

    it('writes to the open lesson and the node', () => {
      expectSaved();
      const [a, b] = store.getState().courseBuilder.courseData.blocks[0].aus;
      expect(a.rangeosScenarioUUID).toBe('uuid-1');
      expect(b.rangeosScenarioUUID).toBeUndefined();
    });

    it('keeps the lesson scenario while no uuid is chosen', () => {
      act(() => {
        mockProps['ScenarioActivityForm'].onSave(RC5ActivityTypeEnum.scenario, {
          rc5id: 'id-1',
          uuid: '',
          name: 'Draft',
        });
      });
      const { scenario: saved, courseData: course } =
        store.getState().courseBuilder;
      expect(saved?.name).toBe('Draft');
      const [au] = course.blocks[0].aus;
      expect(au.rangeosScenarioName).toBe('Draft');
      expect(au.rangeosScenarioUUID).toBeUndefined();
    });

    it('gives the form the chosen scenario after a switch to a team exercise', () => {
      const chosen = { rc5id: 'id-1', uuid: 'uuid-2', name: 'Chosen' };
      act(() => {
        mockProps['ScenarioActivityForm'].onSave(
          RC5ActivityTypeEnum.consoles,
          chosen,
        );
      });
      // The form reloads from its default data when the directive is renamed.
      expect(mockProps['ScenarioActivityForm'].defaultFormData).toEqual(chosen);
    });

    it.each([RC5ActivityTypeEnum.scenario, RC5ActivityTypeEnum.consoles])(
      'writes no %s after the author clicked Delete',
      (activity) => {
        fireEvent.click(
          screen.getByRole('button', { name: 'More block actions' }),
        );
        fireEvent.click(screen.getByRole('menuitem', { name: 'Delete block' }));
        expect(parentEditor.read(() => lexicalNode.isAttached())).toBe(false);

        expectNothingSaved(activity);
        expect(store.getState().courseBuilder.scenario).toBeUndefined();
        expect(store.getState().courseBuilder.teamScenario).toBeUndefined();
      },
    );

    it('writes nothing after the document was replaced', () => {
      parentEditor.update(
        () => $getRoot().clear().append($createParagraphNode()),
        { discrete: true },
      );
      expectNothingSaved();
    });

    it('still writes after its slide was moved', () => {
      const move = { currentBlockIndex: 0, currentAuIndex: 0, newAuIndex: 0 };
      act(() => {
        store.dispatch(
          reorderSlide({ ...move, currentSlideIndex: 0, newSlideIndex: 1 }),
        );
      });
      expect(store.getState().courseBuilder.currentSlideIndex).toBe(1);
      expectSaved();
    });
  });

  it('saves a pending edit after a course save renamed its slide', async () => {
    jest.useFakeTimers();
    try {
      mockHasRealForm = true;
      const { rerender } = render(element(directive('quiz', A)));
      await act(async () => undefined);
      fireEvent.change(screen.getByLabelText('Title'), {
        target: { value: 'Edited' },
      });
      await act(async () => undefined);
      expect(mockUpdateMdastNode).not.toHaveBeenCalled();

      // Nothing else happens in the block between the rename and the timer.
      const renamed = structuredClone(courseData);
      renamed.blocks[0].aus[0].dirPath = 'course/renamed';
      renamed.blocks[0].aus[0].slides[0].filepath = 'course/renamed/one.md';
      act(() => {
        store.dispatch(updateCourseData(renamed));
      });
      rerender(element(directive('quiz', A)));
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });

      expect(mockUpdateMdastNode).toHaveBeenCalledTimes(1);
      const [node] = mockUpdateMdastNode.mock.calls[0];
      expect(JSON.parse(node.children[0].value)).toEqual({
        ...A,
        title: 'Edited',
      });
    } finally {
      jest.useRealTimers();
    }
  });
});
