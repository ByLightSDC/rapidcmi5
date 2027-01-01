import {
  MoveOnCriteriaEnum,
  QuestionGrading,
  QuestionResponse,
  type QuizContent,
  type QuizQuestion,
} from '@rapid-cmi5/cmi5-build-common';

function multipleChoice(
  cmi5QuestionId: string,
  question: string,
  options: string[],
  correctAnswer: string,
): QuizQuestion {
  return {
    cmi5QuestionId,
    question,
    type: QuestionResponse.MultipleChoice,
    typeAttributes: {
      grading: QuestionGrading.Exact,
      correctAnswer,
      options: options.map((text) => ({
        text,
        correct: text === correctAnswer,
      })),
    },
  };
}

function quiz(content: QuizContent) {
  return [
    ':::quiz',
    '```json',
    JSON.stringify(content, null, 2),
    '```',
    ':::',
  ].join('\n');
}

const routeCheck = quiz({
  cmi5QuizId: 'route-check',
  title: 'Quick check',
  passingScore: 80,
  moveOnCriteria: MoveOnCriteriaEnum.NotApplicable,
  questions: [
    multipleChoice(
      'route-1',
      'Which value does the router use to look up a route?',
      ['The page title', 'The destination IP address', 'The file size'],
      'The destination IP address',
    ),
  ],
});

const courseCheck = quiz({
  cmi5QuizId: 'network-check',
  title: 'Course check',
  passingScore: 75,
  moveOnCriteria: MoveOnCriteriaEnum.Passed,
  questions: [
    multipleChoice(
      'network-1',
      'Which device chooses the next hop for a packet?',
      ['The laptop screen', 'A router', 'A DNS record', 'The browser tab'],
      'A router',
    ),
    multipleChoice(
      'network-2',
      'The browser needs an address for a new host name. Which service can provide it?',
      ['HTTP', 'DNS', 'HTML'],
      'DNS',
    ),
    {
      cmi5QuestionId: 'network-3',
      question: 'All the packets that carry a page must take the same route.',
      type: QuestionResponse.TrueFalse,
      typeAttributes: {
        grading: QuestionGrading.Exact,
        correctAnswer: 'false',
      },
    },
    {
      cmi5QuestionId: 'network-4',
      question:
        'An image took 300 ms on one visit and 1,500 ms on the next. How many extra milliseconds did it take?',
      type: QuestionResponse.Number,
      typeAttributes: { grading: QuestionGrading.Exact, correctAnswer: 1200 },
    },
  ],
});

/** The files in a new browser project are ordinary editable course slides. */
export const sampleCourses = [
  {
    path: 'network-foundations',
    title: 'Network foundations',
    description:
      'Follow a request from a laptop to a web server and find out why a page loads slowly.',
    lessons: [
      {
        name: 'Packet delivery',
        slides: [
          {
            title: 'The journey of a packet',
            content: `# The journey of a packet

A single click can send data across dozens of networks. Follow a request from your laptop to a web server, one stop at a time.

## Follow the packet

\`\`\`mermaid
flowchart LR
  laptop[Laptop] --> router[Router] --> server[Web server]
\`\`\`

::::tabs
:::tabContent{title="Laptop"}
Your browser requests a page. The laptop addresses a packet to the server and sends it to the router on your network.
:::
:::tabContent{title="Router"}
The router reads the destination IP address and chooses the next hop. Several more routers may handle the packet before it reaches the server.
:::
:::tabContent{title="Web server"}
The server receives the request and sends a response back in packets. Those packets may take a different route home.
:::
::::

## What’s inside a packet?

A packet is a small unit of data with a header and a payload. The header carries routing information, including the source and destination IP addresses. The payload carries the data being delivered.

:::tip{title="Try it"}
Select the Router tab above. Which part of the packet helps the router decide where to send it next?
:::

## One page, many packets

A browser may need hundreds of packets to display one page. The receiving device uses transport protocols such as TCP to put the data back in order.
`,
          },
          {
            title: 'Choosing the next hop',
            content: `# Choosing the next hop

A router only needs to decide where to send the packet next. It doesn’t need a map of the entire trip.

## Read a routing table

Imagine a router with two paths. It can reach the office network directly. It sends other traffic to its upstream provider.

| Destination | Next hop |
| --- | --- |
| Office network | Local interface |
| All other destinations | Upstream provider |

## Where will the packet go?

A teammate opens a public website outside the office network. The router uses its default route and forwards the packet to the provider.

${routeCheck}
`,
          },
        ],
      },
      {
        name: 'Loading a page',
        slides: [
          {
            title: 'Looking up a name',
            content: `# Looking up a name

You type a name like example.com into the browser. To contact the site, your device needs an IP address.

## From a name to an address

The Domain Name System (DNS) provides the link between a familiar name and records such as an IP address. A stored answer can save a trip across the network.

## How a lookup works

::::steps
:::stepContent{title="Check the cache"}
The browser or operating system looks for an unexpired answer it already has.
:::
:::stepContent{title="Ask a resolver"}
If there is no usable answer, the device asks a DNS resolver. The resolver may query other DNS servers to find the record.
:::
:::stepContent{title="Use the answer"}
The browser can now connect to a server using the returned IP address. The result can be cached for a limited time.
:::
::::

### Example DNS answer

\`example.com\` → \`192.0.2.14\`

A fictional mapping to an IPv4 address.

## A useful distinction

DNS can tell you where to connect. Getting the page is a separate exchange.
`,
          },
          {
            title: 'Requests and responses',
            content: `# Requests and responses

Once your browser connects, it can ask the server for the files it needs to build a page.

## One request, one response

This simplified request asks the server for a page. The response starts with a status code that tells the browser what happened.

\`\`\`text
GET /index.html HTTP/1.1
Host: example.com
\`\`\`

## Read the response

::::accordion
:::accordionContent{title="200 · OK"}
The request succeeded. The browser can read the content in the response.
:::
:::accordionContent{title="304 · Not modified"}
A cached copy is still valid. The browser can use it again.
:::
:::accordionContent{title="404 · Not found"}
The server did not find the requested resource at this address.
:::
::::

## Watch the timing

The page can request a stylesheet, a script and an image at nearly the same time. The last resource to finish can determine when the page finishes loading.

:::tip{title="Measure the difference"}
Compare the same resource across two visits. A file that takes 140 ms on the first visit and 200 ms on the second adds 60 ms.
:::
`,
          },
        ],
      },
      {
        name: 'Putting it together',
        slides: [
          {
            title: 'Find the delay',
            content: `# Find the delay

The same page now takes 1.7 seconds to load. It used to take half a second. Find the request that explains the difference.

## Investigate a slow page

Compare the two page loads below. Which request took the longest, and how much extra time did it add?

| Request | Normal load | Slow load |
| --- | --- | --- |
| Page | 100 ms | 100 ms |
| Stylesheet | 100 ms | 100 ms |
| Image | 300 ms | 1,500 ms |

## Reading the table

Each row is one request. The files load one after another here, so the times in a column add up to the load time.

:::tip{title="Compare the durations"}
For each file, subtract its normal time from its slow time. Look for the biggest increase.
:::

A lab is a practice computer inside the lesson, which opens here when a lab service is connected.

:::scenario
\`\`\`json
{"name":"","uuid":"","moveOnCriteria":"not-applicable"}
\`\`\`
:::
`,
          },
          {
            title: 'Check your understanding',
            content: `# Check your understanding

Answer four questions about how a page reaches your browser. Three correct answers earn a pass. You can review your answers and try again.

${courseCheck}
`,
          },
        ],
      },
    ],
  },
  {
    path: 'sandbox',
    title: 'Getting started',
    description: 'Create a slide, preview it and export a cmi5 package.',
    lessons: [
      {
        name: 'intro',
        slides: [
          {
            title: 'Slide 1',
            content: `# Getting started with RapidCMI5

Try editing this slide. To explore a complete course, open the course name at the top, choose **Switch course**, then **Network foundations**.

## Add a block

Choose **Insert** or type \`/\` on a new line. Pick a block, such as a callout, and type a short tip. Use **Preview** to see the slide as a learner.

## Save your work

Choose **Save** to write your changes. This sample stays in this browser on this device. Clearing site data deletes it. For your own course, create a project in a folder you can keep.

## Work with a repository

To open an existing Git repository, go to **Recent projects**, choose **Clone** and enter the repository URL. To connect a new project, enter the URL under **Remote repository** when you create it.

## Test in an LMS

Choose **Export** to download a cmi5 package. Upload the ZIP file to a learning management system that supports cmi5, then launch a lesson as a learner.
`,
          },
        ],
      },
    ],
  },
];

const lessons = sampleCourses.flatMap((course) => course.lessons);
const slides = lessons.reduce(
  (count, lesson) => count + lesson.slides.length,
  0,
);
export const sampleTitles = sampleCourses
  .map((course) => course.title)
  .join(' and ');
export const sampleCounts = `${sampleCourses.length} courses · ${lessons.length} lessons · ${slides} slides`;
