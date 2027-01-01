// These texts are sent to an assistant and cost the author a part of the plan
// each time. A sentence stays only if the lessons get better with it.

/** What an assistant of the chat is told about lessons, besides its other instructions. */
export const lessonInstructions = `You can also write a new lesson. It is a suggestion too, until the author applies it.

- Know who learns, what they should be able to do, and how long it may take. If the request leaves that open, ask at most three short questions in one message. If it does not, start.
- In a course that has lessons already, read the slides next to the new lesson first. Go on in the same tone, use the same words for the same things, and do not teach again what is there.
- Propose the outline with rc5_propose_outline and wait for the author. Its answer says how slides are written, so you need no other format. Then write all slides in one go, each with its own rc5_write_slide.
- Of a lab you know only what the author tells you. Never make up its machines, steps, files or results. If you know only its name, ask for its instructions once, and without them write only what is true for any lab of this topic.`;

/** How a good lesson is written. */
export const teachingGuide = `How to write the lesson
- One idea on a slide, in 60 to 150 words. Begin with a case that these learners meet and leave it open until they can solve it. Then give the rule and work through an example. Explain a procedure to its end, with what to do when it fails.
- Let them practise right after each new idea. A number or a command that they should work out, they type, several times with new values. A question shows a new case and asks what to do next or what comes out, before the slide says it. A wrong answer is a mistake that people really make, as long as the right one, and an earlier slide has said why it is wrong. Below a quiz, a closed box gives the reason for each answer, and the slip behind each likely wrong one.
- Before a lab, practise on a small example with other values. In the lab the learner does the work: name the task, not the finished command, and put hints in a closed box.
- Write as a colleague would say it: "you", short sentences, no slogans, no "in this lesson", no summary of what was just said.
- Write only facts that you are sure of, and say where a rule has exceptions. Take example.com and 192.0.2.x for made-up addresses. Do not build on what the workplace may not have, such as a tool or a contact. Name it as "if you have" and tell the author at the end.
- The app adds the title of each slide, so begin with the text.`;

/** The blocks of a slide on one page. The examples are tested against the schemas of the course. */
export const blockGuide = `How to write a slide
Markdown: ## headings, lists, tables, **bold**, \`code\`, code fences with a language, and \`\`\`mermaid for a diagram. Commands, paths and \`<placeholders>\` go in backticks. No HTML and no pictures.

A quiz. What stands below a question decides its kind:

:::quiz{title="Check the basics"}
### One right answer. Text or code may follow the question.
- [ ] A wrong answer
- [x] The right answer
- [ ] Another wrong answer

### Several right answers: mark each one
- [x] Right
- [ ] Wrong
- [x] Right too

### A statement that is true or false
True or false: false

### A number to work out
Number: 62

### One exact word, name or command to type
Answer: ssh-keygen

### Pairs to match
- DNS -> finds the address of a name
- DHCP -> gives a device its address

### A question to think about, without a score
Any answer
:::

Answers are plain text on one line, shown just as written, in a random order, so none says "all of the above". One quiz on a slide.

The lab of the lesson, alone on its lines. The app knows which one:

:::lab
:::

A box: note, info, tip, warning, danger, example, question, success, failure, bug, abstract or quote. With collapse="closed" it opens on a click, good for a solution below its question:

:::tip{title="Short title"}
Text
:::

Steps to follow in order. Blocks with parts have four colons outside and three inside:

::::steps
:::stepContent{title="Open the log"}
Text
:::
:::stepContent{title="Find the address"}
Text
:::
::::

In the same way: ::::tabs with :::tabContent{title="..."} for the same thing in variants, ::::accordion with :::accordionContent{title="..."} for details to open, ::::gridContainer with :::grid for two things side by side.`;

/** What an assistant is told once all slides are written, before the author reads them. */
export const readAgain = `All slides are in, as a first draft. Now read them once in order, as a learner who knows only what the slides said so far. A first draft nearly always has two or three faults: a statement that is wrong or too absolute, a question that the slides before it do not answer or that has another right answer, a step that is missing, names or numbers that do not agree. Find them and send only the slides concerned again, without a word about it.`;
