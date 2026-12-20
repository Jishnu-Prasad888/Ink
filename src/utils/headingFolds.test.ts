// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { applyHeadingFolds, foldsHiding } from "./headingFolds";
import { renderMarkdown } from "./markdown";

const DOC =
  "# A\n\nintro\n\n## B\n\nbody[^1]\n\n### C\n\ndeep\n\n## B\n\nsecond\n\n# D\n\n[^1]: note\n";

const render = async (folds: string[], content = DOC) => {
  const root = document.createElement("div");
  root.innerHTML = await renderMarkdown(content);
  applyHeadingFolds(root, content, folds);
  return root;
};
const visible = (root: HTMLElement) =>
  Array.from(root.querySelectorAll(":scope > :is(h1,h2,h3,p):not(.fold-hidden)")).map((el) =>
    el.textContent?.replace("[1]", ""),
  );

describe("preview heading folds", () => {
  it("hides a section up to the next heading of the same or higher level", async () => {
    expect(visible(await render(["1:## B"]))).toEqual(["A", "intro", "B", "B", "second", "D"]);
  });

  it("tells repeated headings apart and nests folds", async () => {
    expect(visible(await render(["2:## B"]))).toEqual([
      "A",
      "intro",
      "B",
      "body",
      "C",
      "deep",
      "B",
      "D",
    ]);
    expect(visible(await render(["1:# A", "1:## B"]))).toEqual(["A", "D"]);
  });

  it("unfolds again without duplicating arrows", async () => {
    const root = await render(["1:# A"]);
    applyHeadingFolds(root, DOC, []);
    expect(visible(root)).toHaveLength(9);
    expect(root.querySelectorAll("h1:first-child > button")).toHaveLength(1);
  });

  it("gives no arrow to empty sections and never hides footnotes", async () => {
    const root = await render(["1:# D"]);
    const last = root.querySelector("h1:last-of-type")!;
    expect(last.querySelector("button")).toBeNull();
    expect(root.querySelector(".footnotes")?.classList.contains("fold-hidden")).toBe(false);
  });

  it("finds every fold hiding an element", async () => {
    const root = await render(["1:# A", "1:## B", "2:## B"]);
    const deep = Array.from(root.querySelectorAll("p")).find((p) => p.textContent === "deep")!;
    expect(foldsHiding(root, deep)).toEqual(["1:## B", "1:# A"]);
    expect(foldsHiding(root, root.querySelector("h1")!)).toEqual([]);
  });
});
