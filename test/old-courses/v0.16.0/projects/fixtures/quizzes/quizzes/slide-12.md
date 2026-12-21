# Form quiz

Start here.

:::quiz{contentWidth="large"}
```json
{
 "cmi5QuizId": "form-quiz",
 "completionRequired": "passed",
 "moveOnCriteria": "passed",
 "passingScore": 70,
 "questions": [
  {
   "question": "A Free Response question?",
   "type": "freeResponse",
   "typeAttributes": {
    "correctAnswer": "Wren",
    "grading": "exact"
   },
   "cmi5QuestionId": "form-quiz_q1"
  },
  {
   "question": "A Number question?",
   "type": "number",
   "typeAttributes": {
    "correctAnswer": "2",
    "grading": "exact"
   },
   "cmi5QuestionId": "form-quiz_q2"
  },
  {
   "question": "A Multiple Choice question?",
   "type": "multipleChoice",
   "typeAttributes": {
    "correctAnswer": "",
    "grading": "exact",
    "options": [
     {
      "text": "Rook",
      "correct": true
     },
     {
      "text": "Bat",
      "correct": false
     }
    ],
    "shuffleAnswers": true
   },
   "cmi5QuestionId": "form-quiz_q3"
  },
  {
   "question": "A Select All question?",
   "type": "selectAll",
   "typeAttributes": {
    "correctAnswer": "",
    "grading": "exact",
    "options": [
     {
      "text": "Rook",
      "correct": true
     },
     {
      "text": "Bat",
      "correct": true
     }
    ],
    "shuffleAnswers": true
   },
   "cmi5QuestionId": "form-quiz_q4"
  },
  {
   "question": "A True False question?",
   "type": "trueFalse",
   "typeAttributes": {
    "correctAnswer": "True",
    "grading": "exact"
   },
   "cmi5QuestionId": "form-quiz_q5"
  },
  {
   "question": "A Matching question?",
   "type": "matching",
   "typeAttributes": {
    "correctAnswer": "",
    "grading": "exact",
    "matching": [
     {
      "option": "Owl",
      "response": "Night"
     },
     {
      "option": "Hawk",
      "response": "Day"
     }
    ]
   },
   "cmi5QuestionId": "form-quiz_q6"
  }
 ],
 "title": "Quiz from the form",
 "rc5id": "20261221225729-8b6fe03a-23d1-4ea6-a811-19555d613e6e"
}
```
:::