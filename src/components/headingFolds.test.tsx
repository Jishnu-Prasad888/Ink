// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { foldedRanges } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useTabStore } from "../store/tabStore";
import { Editor } from "./Editor";
import { foldedHeadingKeys } from "./headingFoldExtension";
import { MarkdownPreview } from "./MarkdownPreview";

const DOC = "# A\n\n- [ ] task\n\n## B\n\nbody\n\nSetext\n===\n\nend\n";

const Harness = () => {
  const tab = useTabStore((state) => state.tabs[0]);
  return (
    <>
      <Editor tab={tab} />
      <MarkdownPreview tab={tab} />
    </>
  );
};

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)));

describe("heading folds across panes", () => {
  let host: HTMLElement;
  let root: Root;
  const view = () => EditorView.findFromDOM(host.querySelector<HTMLElement>(".cm-editor")!)!;
  const toggle = (index: number) =>
    host.querySelectorAll<HTMLElement>(".heading-fold-toggle")[index];
  const stored = () => useTabStore.getState().tabs[0].foldedHeadings;
  const mount = async () => {
    root = createRoot(host);
    await act(async () => root.render(<Harness />));
    await settle();
  };

  beforeEach(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    host = document.body.appendChild(document.createElement("div"));
    useTabStore.setState({ tabs: [] });
    useTabStore.getState().addTab({
      type: "markdown",
      filePath: null,
      fileName: "a.md",
      content: DOC,
      mode: "split",
      isDirty: false,
    });
    await mount();
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  it("folds the editor from the preview and back", async () => {
    await act(async () => toggle(0).click());
    expect(foldedHeadingKeys(view().state)).toEqual(["1:# A"]);
    const ranges: string[] = [];
    foldedRanges(view().state).between(0, DOC.length, (from, to) => {
      ranges.push(DOC.slice(from, to));
    });
    expect(ranges).toEqual(["\n\n- [ ] task\n\n## B\n\nbody"]);
    await act(async () => toggle(0).click());
    expect(foldedRanges(view().state).size).toBe(0);
  });

  it("folds the preview from the editor's arrow", async () => {
    await act(async () => toggle(2).click());
    expect(stored()).toEqual(["1:Setext"]);
    await act(async () => {
      host.querySelector<HTMLElement>(".cm-foldPlaceholder")!.click();
    });
    expect(stored()).toEqual([]);
    expect(toggle(2).getAttribute("aria-expanded")).toBe("true");
  });

  it("keeps folds when a task is ticked in the preview", async () => {
    await act(async () => toggle(1).click());
    await act(async () => host.querySelector<HTMLInputElement>(".task-list-item input")!.click());
    await settle();
    expect(view().state.doc.toString()).toContain("- [x] task");
    expect(foldedHeadingKeys(view().state)).toEqual(["1:## B"]);
    expect(stored()).toEqual(["1:## B"]);
    expect(toggle(1).getAttribute("aria-expanded")).toBe("false");
  });

  it("keeps a section folded while its heading is edited, and after remounting", async () => {
    await act(async () => toggle(1).click());
    const end = DOC.indexOf("## B") + 4;
    await act(async () => view().dispatch({ changes: { from: end, insert: "etter" } }));
    expect(stored()).toEqual(["1:## Better"]);
    expect(toggle(1).getAttribute("aria-expanded")).toBe("false");
    await settle();
    expect(toggle(1).getAttribute("aria-expanded")).toBe("false");
    await act(async () => root.unmount());
    await mount();
    expect(foldedHeadingKeys(view().state)).toEqual(["1:## Better"]);
    expect(toggle(1).getAttribute("aria-expanded")).toBe("false");
  });
});
