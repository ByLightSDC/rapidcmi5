import { ReviewProps } from '@rapid-cmi5/cmi5-build-common';
import useQuizGrader from '../../hooks/useQuizGrader';

export default function ReviewFreeResponse(props: ReviewProps) {
  const { question, answer } = props;
  const { getReviewIndication } = useQuizGrader();
  return (
    <div>
      <p>You answered: </p>

      <div
        className={`option-rangeos ${getReviewIndication(question, answer)}`}
      >
        <p>{answer}</p>
      </div>
      <p>Correct Answer: </p>
      <div
        className={`option-rangeos border border-[color-mix(in_srgb,currentColor_18%,transparent)] [&.bg-green-800]:text-white [&.bg-red-800]:text-white`}
      >
        <p>{question.typeAttributes.correctAnswer}</p>
      </div>
    </div>
  );
}
