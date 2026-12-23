# Capture the flag plain

:::ctf{contentWidth="large"}
```json
{
 "cmi5QuizId": "ctf-plain",
 "title": "Find the feather",
 "completionRequired": "attempted",
 "moveOnCriteria": "completed-and-passed",
 "passingScore": 100,
 "display": {
  "shouldNumberQuestions": false
 },
 "questions": [
  {
   "cmi5QuestionId": "q1",
   "question": "What is the flag?",
   "type": "freeResponse",
   "typeAttributes": {
    "grading": "exact",
    "correctAnswer": "FLAG{feather}"
   }
  },
  {
   "cmi5QuestionId": "q2",
   "question": "And the second?",
   "type": "freeResponse",
   "typeAttributes": {
    "grading": "exact",
    "correctAnswer": "FLAG{wing}"
   }
  }
 ]
}
```
:::