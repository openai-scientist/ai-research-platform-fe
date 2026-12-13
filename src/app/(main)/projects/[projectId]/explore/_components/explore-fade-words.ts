/**
 * A rehype plugin that wraps each word of rendered Markdown in `<span class="explore-word">`, so
 * a word fades in when it first appears. Words already on screen keep their element across
 * re-renders, so only new words animate. Code is left as it is; a formula fades in whole.
 */
interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function classes(node: HastNode): string[] {
  const value = node.properties?.className;
  if (Array.isArray(value)) return value.map(String);
  return typeof value === "string" ? value.split(/\s+/) : [];
}

function word(children: HastNode[]): HastNode {
  return { type: "element", tagName: "span", properties: { className: ["explore-word"] }, children };
}

function wrapWords(node: HastNode): void {
  if (!node.children) return;
  const out: HastNode[] = [];
  for (const child of node.children) {
    if (child.type === "text" && child.value) {
      for (const part of child.value.split(/(\s+)/)) {
        if (!part) continue;
        out.push(/^\s+$/.test(part) ? { type: "text", value: part } : word([{ type: "text", value: part }]));
      }
    } else if (child.type === "element" && classes(child).some((name) => name.startsWith("katex"))) {
      out.push(word([child]));
    } else {
      if (child.type === "element" && child.tagName !== "code" && child.tagName !== "pre") wrapWords(child);
      out.push(child);
    }
  }
  node.children = out;
}

export function rehypeFadeWords() {
  return (tree: HastNode) => {
    wrapWords(tree);
  };
}
