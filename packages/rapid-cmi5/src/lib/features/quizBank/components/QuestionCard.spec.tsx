/** @jest-environment jsdom */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import QuestionCard from './QuestionCard';

test('expanding a question is a separate keyboard action from selecting it', async () => {
  const user = userEvent.setup();
  const actions: string[] = [];
  const toggleExpand = () => actions.push('expand');
  const handleSelect = () => actions.push('select');
  render(
    <QuestionCard
      q={{
        uuid: 'one',
        author: 'Sam',
        dateCreated: '',
        dateEdited: '',
        tags: [],
        rc5QuizBankApiVersion: 1,
        publicQuestion: true,
        question: 'What is a router?',
        questionType: 'freeResponse',
        cmi5QuestionId: 'one',
        correctAnswer: 'A device',
        grading: 'exact',
      }}
      isExpanded={false}
      isSelected={false}
      multiSelect
      toggleExpand={toggleExpand}
      handleSelect={handleSelect}
    />,
  );
  const expand = screen.getByRole('button', {
    name: 'Expand question',
    expanded: false,
  });
  expect(expand.parentElement?.closest('button')).toBeNull();
  await user.tab();
  expect(document.activeElement).toBe(expand);
  await user.keyboard('{Enter}');
  expect(actions).toEqual(['expand']);
  await user.tab();
  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: /What is a router/ }),
  );
  await user.keyboard(' ');
  expect(actions).toEqual(['expand', 'select']);
});
