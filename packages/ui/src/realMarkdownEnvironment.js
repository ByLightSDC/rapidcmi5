const { TestEnvironment } = require('jest-environment-jsdom');

/**
 * Jest cannot load the Markdown packages into a test, and the shared preset puts mocks
 * in their place. This environment loads the real ones outside of the test and hands them
 * over as a global value.
 */
module.exports = class extends TestEnvironment {
  async setup() {
    await super.setup();
    const [markdown, raw, katex, gfm, math, directive, tree, parser, code] =
      await Promise.all([
        import('react-markdown'),
        import('rehype-raw'),
        import('rehype-katex'),
        import('remark-gfm'),
        import('remark-math'),
        import('remark-directive'),
        import('unist-util-visit'),
        import('mdast-util-from-markdown'),
        import('react-syntax-highlighter'),
      ]);
    this.global.realMarkdown = {
      Markdown: markdown.default,
      Highlighter: code.Prism,
      plugins: {
        'remark-gfm': gfm.default,
        'remark-math': math.default,
        'remark-directive': directive.default,
        'rehype-raw': raw.default,
        'rehype-katex': katex.default,
      },
      helpers: {
        ...tree,
        ...parser,
        defaultUrlTransform: markdown.defaultUrlTransform,
      },
    };
  }
};
