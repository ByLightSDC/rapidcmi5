import type { Extension } from 'mdast-util-from-markdown';
import type {
  Code,
  Construct,
  Extension as Syntax,
  State,
} from 'micromark-util-types';

// The standalone UI build does not load the JSX tokenizer's type declarations.
declare module 'micromark-util-types' {
  interface TokenTypeMap {
    mdxJsxFlowTagMarker: 'mdxJsxFlowTagMarker';
  }
}

/** Keep the exact token, including spaces that the parser omits from its data. */
export const commentFromMarkdown: Extension = {
  canContainEols: ['comment'],
  enter: {
    comment() {
      this.buffer();
    },
  },
  exit: {
    comment(token) {
      this.resume();
      this.enter({ type: 'html', value: this.sliceSerialize(token) }, token);
      this.exit(token);
    },
  },
};

const lessThan = '<'.charCodeAt(0);

// The JSX flow parser throws on a declaration, even after a valid tag.
// Let ordinary paragraph parsing handle the tags and inline comments together.
function allowComments(jsx: Construct): Construct {
  return {
    ...jsx,
    tokenize(effects, ok, nok) {
      const guard =
        (state: State): State =>
        (code) => {
          if (
            code === '!'.charCodeAt(0) &&
            this.previous === lessThan &&
            this.events.at(-1)?.[1].type === 'mdxJsxFlowTagMarker'
          ) {
            return nok(code);
          }
          const next = state(code);
          return next && guard(next);
        };
      return guard(jsx.tokenize.call(this, effects, ok, nok));
    },
  };
}

// Micromark reserves the first two negative codes for tabs and padding.
const isSpace = (code: Code) => code === 32 || code === -1 || code === -2;

// The space separating a leading comment from the first word belongs to
// the source only. Keep spaces between words when omitting an inline note.
function omitLeadingSpace(comment: Construct): Construct {
  return {
    ...comment,
    tokenize(effects, ok, nok) {
      const space: State = (code) => {
        if (!isSpace(code)) return ok(code);
        effects.consume(code);
        return space;
      };
      return effects.attempt(comment, this.previous === null ? space : ok, nok);
    },
  };
}

function blockComment(
  comment: Construct,
  jsx: Construct,
  readOnly: boolean,
): Construct {
  return {
    ...comment,
    tokenize(effects, ok, nok) {
      let adjacent = false;
      const after: State = (code) => {
        if (isSpace(code)) {
          effects.consume(code);
          return after;
        }
        // Adjacent comments alone share one paragraph in the editor. In
        // playback an empty paragraph would take the place of a section.
        if (code === null || code < -2) {
          return adjacent && !readOnly ? nok(code) : ok(code);
        }
        if (code !== lessThan) {
          // Let the installed block rules decide whether a paragraph follows.
          const { flow, contentInitial } = this.parser.constructs;
          return effects.attempt(
            flow,
            ok,
            effects.attempt(contentInitial, ok, nok),
          )(code);
        }

        const start = this.events.length;
        const afterTag: State = (next) => {
          // The picture writer turns an inline Markdown image into an img
          // tag. Keep it in the same paragraph on the next import.
          const tag = this.events[start]?.[1];
          if (tag && /^<img[\s/]/i.test(this.sliceSerialize(tag)))
            return nok(next);
          return ok(next);
        };
        return effects.attempt(
          comment,
          (next) => {
            adjacent = true;
            return after(next);
          },
          effects.attempt(jsx, afterTag, nok),
        )(code);
      };
      return effects.attempt(comment, after, nok);
    },
  };
}

/** Leave comments followed by text to the ordinary paragraph tokenizer. */
export function withCommentLines(
  extensions: Syntax[],
  readOnly: boolean,
): Syntax[] {
  const jsx = extensions.find((extension) => {
    const flow = extension.flow?.[lessThan];
    return flow && !Array.isArray(flow) && flow.name === 'mdxJsxFlowTag';
  })?.flow?.[lessThan];
  if (!jsx || Array.isArray(jsx)) return extensions;
  const wrapped = allowComments(jsx);
  return extensions.map((extension) => {
    const flow = extension.flow?.[lessThan];
    const text = extension.text?.[lessThan];
    if (!flow || Array.isArray(flow)) return extension;
    if (flow === jsx) {
      return { ...extension, flow: { ...extension.flow, [lessThan]: wrapped } };
    }
    // Only comments use the same tokenizer for blocks and inline text.
    if (!text || Array.isArray(text) || text.tokenize !== flow.tokenize)
      return extension;
    return {
      ...extension,
      flow: {
        ...extension.flow,
        [lessThan]: blockComment(flow, wrapped, readOnly),
      },
      text: readOnly
        ? { ...extension.text, [lessThan]: omitLeadingSpace(text) }
        : extension.text,
    };
  });
}
