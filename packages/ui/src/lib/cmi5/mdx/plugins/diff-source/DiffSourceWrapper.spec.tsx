import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { DiffSourceWrapper } from './DiffSourceWrapper';

let mockError: { error: string; source: string } | null = null;

jest.mock('@mdxeditor/editor', () => ({
  Cell: (value: unknown) => () => value,
  markdownProcessingError$: () => mockError,
  viewMode$: () => 'rich-text',
}));

jest.mock('@mdxeditor/gurx', () => ({
  useCellValues: (...cells: (() => unknown)[]) => cells.map((cell) => cell()),
}));

jest.mock('./DiffViewer', () => ({ DiffViewer: () => null }));
jest.mock('./SourceEditor', () => ({ SourceEditor: () => null }));

describe('DiffSourceWrapper', () => {
  it('hides rich text until the Markdown import error clears', () => {
    const editor = <div>Slide content</div>;
    const { rerender } = render(
      <DiffSourceWrapper>{editor}</DiffSourceWrapper>,
    );
    const content = screen.getByText('Slide content');
    expect(content).toBeVisible();

    mockError = { error: 'Invalid Markdown', source: '<' };
    rerender(<DiffSourceWrapper>{editor}</DiffSourceWrapper>);
    expect(screen.getByText('Invalid Markdown.')).toBeVisible();
    expect(content).toBeInTheDocument();
    expect(content).not.toBeVisible();

    mockError = null;
    rerender(<DiffSourceWrapper>{editor}</DiffSourceWrapper>);
    expect(screen.queryByText('Invalid Markdown.')).not.toBeInTheDocument();
    expect(content).toBeVisible();
  });
});
