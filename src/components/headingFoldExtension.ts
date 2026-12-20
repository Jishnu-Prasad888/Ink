import {
  ensureSyntaxTree,
  foldedRanges,
  foldEffect,
  foldGutter,
  syntaxTree,
  unfoldEffect,
} from "@codemirror/language";
import type { EditorState, StateEffect } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { createFoldChevron, createHeadingKeyer } from "../utils/headingFolds";

const PARSE_BUDGET_MS = 500;

interface HeadingSection {
  key: string;
  /** End of the heading's first line, where its fold starts. */
  from: number;
  /** End of the last block in the section. */
  to: number;
}

const headingSections = (state: EditorState): HeadingSection[] => {
  const tree = ensureSyntaxTree(state, state.doc.length, PARSE_BUDGET_MS) ?? syntaxTree(state);
  const keyFor = createHeadingKeyer();
  const sections: HeadingSection[] = [];
  const open: { level: number; section: HeadingSection }[] = [];

  for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
    const match = /^(?:ATX|Setext)Heading([1-6])$/.exec(node.name);
    if (match) {
      const level = Number(match[1]);
      while (open.length > 0 && open[open.length - 1].level >= level) open.pop();
      const line = state.doc.lineAt(node.from);
      const section = { key: keyFor(line.text), from: line.to, to: line.to };
      sections.push(section);
      for (const parent of open) parent.section.to = node.to;
      open.push({ level, section });
    } else {
      for (const parent of open) parent.section.to = node.to;
    }
  }
  return sections;
};

const foldsByStart = (state: EditorState) => {
  const folds = new Map<number, { from: number; to: number }>();
  foldedRanges(state).between(0, state.doc.length, (from, to) => {
    folds.set(from, { from, to });
  });
  return folds;
};

/** Keys of the headings whose sections are folded in the editor. */
export const foldedHeadingKeys = (state: EditorState): string[] => {
  const folds = foldsByStart(state);
  if (folds.size === 0) return [];
  return headingSections(state)
    .filter((section) => folds.has(section.from))
    .map((section) => section.key);
};

/** Makes the editor's folded headings match `keys`, leaving other folds (lists, code) alone. */
export const applyFoldedHeadings = (view: EditorView, keys: readonly string[]) => {
  const folds = foldsByStart(view.state);
  if (keys.length === 0 && folds.size === 0) return;
  const wanted = new Set(keys);
  const effects: StateEffect<{ from: number; to: number }>[] = [];
  for (const { key, from, to } of headingSections(view.state)) {
    const current = folds.get(from);
    if (wanted.has(key) && !current && to > from) effects.push(foldEffect.of({ from, to }));
    else if (!wanted.has(key) && current) effects.push(unfoldEffect.of(current));
  }
  if (effects.length > 0) view.dispatch({ effects });
};

export const foldArrowGutter = foldGutter({
  markerDOM: (open) => {
    const chevron = createFoldChevron();
    chevron.classList.toggle("is-folded", !open);
    chevron.title = open ? "Collapse" : "Expand";
    return chevron;
  },
});
