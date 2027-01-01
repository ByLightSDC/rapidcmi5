import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { DiffSourceWrapper } from './DiffSourceWrapper';

let mockError: { error: string; source: string } | null = null;
let mockEditError: string | null = null;

jest.mock('@mdxeditor/editor', () => ({
  Cell: (value: unknown) => () => value,
  markdown$: () => 'Text',
  markdownProcessingError$: () => mockError,
  markdownSourceEditorValue$: () => 'Text',
  viewMode$: () => 'rich-text',
}));

jest.mock('@mdxeditor/gurx', () => ({
  useCellValues: (...cells: (() => unknown)[]) => cells.map((cell) => cell()),
}));

jest.mock('../write-check/vars', () => ({
  slideTitle$: () => 'Tides',
  editError$: () => mockEditError,
  openedSlides$: () => 0,
}));

jest.mock('./DiffViewer', () => ({ DiffViewer: () => null }));
jest.mock('./SourceEditor', () => ({ SourceEditor: () => null }));

describe('DiffSourceWrapper', () => {
  afterEach(() => {
    mockError = null;
    mockEditError = null;
  });

  it('hides rich text until the Markdown import error clears', () => {
    const editor = <div>Slide content</div>;
    const { rerender } = render(
      <DiffSourceWrapper>{editor}</DiffSourceWrapper>,
    );
    const content = screen.getByText('Slide content');
    expect(content).toBeVisible();

    mockError = { error: 'Error parsing markdown: Odd sign', source: '<' };
    rerender(<DiffSourceWrapper>{editor}</DiffSourceWrapper>);
    const details = screen.getByText('Details').closest('details');
    expect(details).not.toHaveAttribute('open');
    expect(details).toHaveTextContent('Error parsing markdown: Odd sign.');
    expect(content).toBeInTheDocument();
    expect(content).not.toBeVisible();

    mockError = null;
    rerender(<DiffSourceWrapper>{editor}</DiffSourceWrapper>);
    expect(screen.queryByText('Details')).not.toBeInTheDocument();
    expect(content).toBeVisible();
  });

  it('names the slide that rich text cannot edit, and points to Edit Markdown', () => {
    mockError = { error: 'Unknown content', source: 'Text' };
    render(<DiffSourceWrapper>Slide content</DiffSourceWrapper>);
    const notice = screen.getByRole('alert');
    expect(notice).toHaveTextContent(
      'The slide "Tides" cannot be edited in rich text.',
    );
    expect(notice).toHaveTextContent('Use Edit Markdown');
    expect(screen.getByText('Unknown content.')).toBeVisible();
  });

  it('names the slide whose last changes cannot be saved, and keeps it in view', () => {
    mockEditError = 'Unknown content';
    render(
      <DiffSourceWrapper>
        <div>Slide content</div>
      </DiffSourceWrapper>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The last changes to the slide "Tides" cannot be saved. Undo them to go on.',
    );
    expect(screen.getByText('Slide content')).toBeVisible();
  });
});
