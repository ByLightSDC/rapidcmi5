import type { Construct, State } from 'micromark-util-types';

const opening = '<code class="language-math math-inline">';
const closing = '</code>';

/** Release tables contain literal math signs that Markdown would otherwise consume. */
export const tableFormula: Construct = {
  tokenize(effects, ok, nok) {
    const references = this.parser.constructs.string[38];
    let index = 0;
    const open: State = (code) => {
      if (code !== opening.charCodeAt(index)) return nok(code);
      if (!index) effects.enter('mathText');
      effects.consume(code);
      return ++index === opening.length ? text : open;
    };
    const text: State = (code) => {
      if (code === 60) {
        index = 0;
        return close(code);
      }
      if (code === 38 && references)
        return effects.attempt(references, text, literal)(code);
      return literal(code);
    };
    const literal: State = (code) => {
      if (code === null || code < -2) return nok(code);
      effects.enter('mathTextData');
      effects.consume(code);
      return more;
    };
    const more: State = (code) => {
      if (code === 38 || code === 60 || code === null || code < -2) {
        effects.exit('mathTextData');
        return text(code);
      }
      effects.consume(code);
      return more;
    };
    const close: State = (code) => {
      if (code !== closing.charCodeAt(index)) return nok(code);
      effects.consume(code);
      if (++index < closing.length) return close;
      effects.exit('mathText');
      return ok;
    };
    return open;
  },
};
