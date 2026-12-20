import { FOLD_HIDDEN_CLASS, SOURCE_LINE_ATTR } from "./markdown";

export const FOLD_TOGGLE_CLASS = "heading-fold-toggle";
const FOLDED_HEADING_CLASS = "is-folded";

const CHEVRON =
  '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>';

export const createFoldChevron = () => {
  const chevron = document.createElement("span");
  chevron.className = "fold-chevron";
  chevron.innerHTML = CHEVRON;
  return chevron;
};

/**
 * Names headings by their source text rather than by line number, so folds
 * survive edits elsewhere in the document. Repeated headings are numbered.
 */
export const createHeadingKeyer = () => {
  const seen = new Map<string, number>();
  return (sourceLine: string) => {
    const text = sourceLine.trim();
    const count = (seen.get(text) ?? 0) + 1;
    seen.set(text, count);
    return `${count}:${text}`;
  };
};

export const sameFolds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((key, index) => key === b[index]);

const headingLevel = (element: Element) => {
  const match = /^H([1-6])$/.exec(element.tagName);
  return match && element.hasAttribute(SOURCE_LINE_ATTR) ? Number(match[1]) : null;
};

/** Footnotes are gathered after the last heading but don't belong to its section. */
const isFootnotes = (element: Element) =>
  element.matches(".footnotes, .footnotes-sep, section.footnotes");

const ensureToggle = (heading: HTMLElement, key: string, folded: boolean) => {
  let toggle = heading.querySelector<HTMLButtonElement>(`:scope > .${FOLD_TOGGLE_CLASS}`);
  if (!toggle) {
    toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = FOLD_TOGGLE_CLASS;
    toggle.append(createFoldChevron());
    heading.prepend(toggle);
  }
  toggle.dataset.foldKey = key;
  toggle.setAttribute("aria-expanded", String(!folded));
  toggle.setAttribute("aria-label", folded ? "Expand section" : "Collapse section");
};

/** Adds fold arrows to a rendered document's headings and hides the folded sections. */
export const applyHeadingFolds = (
  root: HTMLElement,
  content: string,
  foldedKeys: readonly string[],
) => {
  const lines = content.split(/\r\n?|\n/);
  const folded = new Set(foldedKeys);
  const keyFor = createHeadingKeyer();
  let hiddenBelow: number | null = null;

  for (const element of Array.from(root.children) as HTMLElement[]) {
    const level = headingLevel(element);
    if (isFootnotes(element) || (level !== null && hiddenBelow !== null && level <= hiddenBelow)) {
      hiddenBelow = null;
    }
    element.classList.toggle(FOLD_HIDDEN_CLASS, hiddenBelow !== null);
    if (level === null) continue;

    const key = keyFor(lines[Number(element.getAttribute(SOURCE_LINE_ATTR))] ?? "");
    const next = element.nextElementSibling;
    const nextLevel = next && headingLevel(next);
    const hasSection =
      next !== null && !isFootnotes(next) && (nextLevel === null || nextLevel > level);
    const isFolded = hasSection && folded.has(key);
    element.classList.toggle(FOLDED_HEADING_CLASS, isFolded);
    if (hasSection) ensureToggle(element, key, isFolded);
    if (isFolded && hiddenBelow === null) hiddenBelow = level;
  }
};

/** Keys of the folded headings whose sections currently hide `target`. */
export const foldsHiding = (root: HTMLElement, target: Element): string[] => {
  let block: Element | null = target;
  while (block && block.parentElement !== root) block = block.parentElement;
  if (!block?.classList.contains(FOLD_HIDDEN_CLASS)) return [];

  const keys: string[] = [];
  let level = headingLevel(block) ?? 7;
  for (let prev = block.previousElementSibling; prev; prev = prev.previousElementSibling) {
    const prevLevel = headingLevel(prev);
    if (prevLevel === null || prevLevel >= level) continue;
    level = prevLevel;
    const key = prev.querySelector<HTMLElement>(`:scope > .${FOLD_TOGGLE_CLASS}`)?.dataset.foldKey;
    if (key && prev.classList.contains(FOLDED_HEADING_CLASS)) keys.push(key);
  }
  return keys;
};
