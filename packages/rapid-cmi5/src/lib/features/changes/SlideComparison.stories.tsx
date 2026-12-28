import type { Meta, StoryObj } from '@storybook/react-webpack5';
import { SlideComparison } from './SlideComparison';

const meta = {
  title: 'Changes/Slide comparison',
  component: SlideComparison,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof SlideComparison>;
export default meta;

function birds(correct: string) {
  const question = {
    question: 'Which bird dives for fish?',
    type: 'multipleChoice',
    cmi5QuestionId: 'bird',
    typeAttributes: {
      grading: 'exact',
      correctAnswer: '',
      options: ['Penguin', 'Wren', 'Swift'].map((text) => ({
        text,
        correct: text === correct,
      })),
    },
  };
  return [
    '# Birds at sea',
    'Some birds use their **wings** to swim.',
    ':::tip{title="Field note"}\nLook for short, strong flippers.\n:::',
    ':::quiz\n```json\n' +
      JSON.stringify({
        title: 'Feeding habits',
        passingScore: 80,
        questions: [question],
      }) +
      '\n```\n:::',
  ].join('\n\n');
}

export const AnswerKey: StoryObj<typeof meta> = {
  args: {
    left: {
      label: 'Before',
      slide: { version: 'before', path: 'birds/sea.md', text: birds('Swift') },
    },
    right: {
      label: 'Current',
      slide: {
        version: 'current',
        path: 'birds/sea.md',
        text: birds('Penguin'),
      },
    },
    readFile: async () => null,
  },
};

const picture = '\n\n<img alt="Penguin" src="https://example.com/a.png" />';
export const HiddenSetting: StoryObj<typeof meta> = {
  args: {
    ...AnswerKey.args,
    left: {
      label: 'Before',
      slide: {
        version: 'before',
        path: 'birds/sea.md',
        text: '# Birds\n\n```python\nfly()\n```\n\n<!-- Wren -->' + picture,
      },
    },
    right: {
      label: 'Current',
      slide: {
        version: 'current',
        path: 'birds/sea.md',
        text:
          '# Birds\n\n```ruby\nfly()\n```' + picture.replace('a.png', 'b.png'),
      },
    },
  },
};
