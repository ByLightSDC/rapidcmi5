# Every question type

:::quiz
```json
{
 "cmi5QuizId": "quiz-types",
 "title": "Check yourself",
 "completionRequired": "attempted",
 "moveOnCriteria": "completed",
 "passingScore": 80,
 "questions": [
  {
   "cmi5QuestionId": "q1",
   "question": "Name the sense a kiwi hunts with.",
   "type": "freeResponse",
   "typeAttributes": {
    "grading": "exact",
    "correctAnswer": "Smell"
   }
  },
  {
   "cmi5QuestionId": "q2",
   "question": "How many wings has a wren?",
   "type": "number",
   "typeAttributes": {
    "grading": "exact",
    "correctAnswer": 2
   }
  },
  {
   "cmi5QuestionId": "q3",
   "question": "Which bird swims under water?",
   "type": "multipleChoice",
   "typeAttributes": {
    "correctAnswer": "",
    "grading": "exact",
    "shuffleAnswers": true,
    "options": [
     {
      "text": "Penguin",
      "correct": true
     },
     {
      "text": "Swift",
      "correct": false
     },
     {
      "text": "Wren",
      "correct": false
     }
    ]
   }
  },
  {
   "cmi5QuestionId": "q4",
   "question": "Owls can turn their eyes.",
   "type": "trueFalse",
   "typeAttributes": {
    "grading": "exact",
    "correctAnswer": "False"
   }
  },
  {
   "cmi5QuestionId": "q5",
   "question": "Which of these are birds?",
   "type": "selectAll",
   "typeAttributes": {
    "correctAnswer": "",
    "grading": "exact",
    "shuffleAnswers": true,
    "options": [
     {
      "text": "Rook",
      "correct": true
     },
     {
      "text": "Bat",
      "correct": false
     },
     {
      "text": "Kite",
      "correct": true
     }
    ]
   }
  },
  {
   "cmi5QuestionId": "q6",
   "question": "Match the following:",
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
   }
  }
 ]
}
```
:::