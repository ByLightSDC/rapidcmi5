/** What the comparison has to know about a drawn part and cannot read from its content. */
export interface NodeFacts {
  /** What can be seen of its settings, such as the type of a callout, by their names. */
  settings?: Record<string, string>;
  /** The name of a text that stands in the settings, such as a title. */
  label?: string;
  /** Whether that text is only the name of the block, because the author wrote none. */
  isDefault?: boolean;
}

const facts = new WeakMap<object, NodeFacts>();

export const setFacts = (node: object, known: NodeFacts) => {
  facts.set(node, known);
};
export const factsOf = (node?: object): NodeFacts =>
  (node && facts.get(node)) ?? {};
