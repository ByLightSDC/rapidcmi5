import useQuizGrader from '../../hooks/useQuizGrader';
import { MarkdownConvertorQuiz } from '../../../markdown/MarkdownConvertor';
import { ReviewProps } from '@rapid-cmi5/cmi5-build-common';

export default function ReviewMultipleChoice(props: ReviewProps) {
  const { question, answer } = props;
  const { getReviewIndication } = useQuizGrader();
  return (
    <div>
      {question.typeAttributes.options?.map((option, optionIndex) => (
        <MarkdownConvertorQuiz
          markdown={option.text}
          className={`border border-[color-mix(in_srgb,currentColor_18%,transparent)] [&.bg-green-800]:text-white [&.bg-red-800]:text-white option-rangeos ${getReviewIndication(
            question,
            answer,
            optionIndex,
          )}`}
        />
      ))}
    </div>
  );
}
