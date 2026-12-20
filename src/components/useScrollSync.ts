import { useEffect, type RefObject } from "react";
import { EditorView } from "@codemirror/view";
import { FOLD_TOGGLE_CLASS } from "../utils/headingFolds";
import { FOLD_HIDDEN_CLASS, SOURCE_LINE_ATTR } from "../utils/markdown";
import { alignRows, mapScroll, normalizeAnchors, type ScrollAnchor } from "../utils/scrollSync";
import { EDITOR_LAYOUT_EVENT, lineTextTop, readSpacers, writeSpacers } from "./rowAlignment";
import { DOCUMENT_ZOOM_EVENT, type DocumentZoomDetail } from "../utils/wheelZoom";

/** A programmatic scroll lands within this many px of its target. */
const ECHO_TOLERANCE_PX = 2;
/** Sections whose heights differ by more than this are not padded level. */
const MAX_SPACER_PX = 200;
/** While typing, wait for the preview to catch up before realigning. */
const TYPING_SETTLE_MS = 200;

const PREVIEW_SPACER = "--row-spacer";
const readPreviewSpacer = (el: HTMLElement) =>
  parseFloat(el.style.getPropertyValue(PREVIEW_SPACER)) || 0;
const writePreviewSpacer = (el: HTMLElement, height: number) => {
  if (readPreviewSpacer(el) === height) return;
  if (height > 0) el.style.setProperty(PREVIEW_SPACER, `${height}px`);
  else el.style.removeProperty(PREVIEW_SPACER);
};

const isAtBottom = (el: HTMLElement) => el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
const maxScroll = (el: HTMLElement) => Math.max(0, el.scrollHeight - el.clientHeight);

/**
 * Keeps the editor and preview scrolled to the same place in the document
 * while both are visible, with matching headings on the same row. Whichever pane the user scrolls drives the other.
 */
export const useScrollSync = (containerRef: RefObject<HTMLElement | null>, enabled: boolean) => {
  useEffect(() => {
    const container = containerRef.current;
    if (!enabled || !container) return;

    let view: EditorView | null = null;
    let preview: HTMLElement | null = null;
    let anchors: ScrollAnchor[] = [];
    let frame = 0;
    let needsAlign = true;
    let settleTimer = 0;
    let lastEdit = -Infinity;
    let pending: "editor" | "preview" | null = null;
    // The scrollTop we last set on each pane, so its echo scroll event is ignored.
    const expected = { editor: -1, preview: -1 };
    // The pane the user last scrolled; a preview re-render re-syncs from it.
    let leader: "editor" | "preview" = "editor";

    const resolve = () => {
      const editorEl = container.querySelector<HTMLElement>(".editor-pane .cm-editor");
      view = editorEl ? EditorView.findFromDOM(editorEl) : null;
      preview = container.querySelector<HTMLElement>(".preview-pane .markdown-preview");
      return Boolean(view && preview);
    };

    /**
     * Pads headings level with each other and rebuilds the scroll anchors.
     * Everything is measured first, with existing spacers subtracted.
     */
    const align = (view: EditorView, preview: HTMLElement) => {
      const { doc } = view.state;
      const scroller = view.scrollDOM;
      const previewRect = preview.getBoundingClientRect();
      const scrollerTop = scroller.getBoundingClientRect().top;
      const previewOrigin = previewRect.top - preview.scrollTop;
      const editorOrigin = view.documentTop - scrollerTop + scroller.scrollTop;
      const editorSpacers = readSpacers(view);

      const blocks: (ScrollAnchor & { el: HTMLElement; pos: number; heading: boolean })[] = [];
      let editorPadding = 0;
      let previewPadding = 0;
      let spacerIndex = 0;
      for (const el of Array.from(preview.children) as HTMLElement[]) {
        const lineAttr = el.getAttribute(SOURCE_LINE_ATTR);
        const line = Number(lineAttr);
        // Folded blocks have no position of their own.
        if (lineAttr === null || line >= doc.lines || el.classList.contains(FOLD_HIDDEN_CLASS)) {
          continue;
        }
        const heading = /^H[1-6]$/.test(el.tagName);
        const pos = doc.line(line + 1).from;
        let top = el.getBoundingClientRect().top - previewOrigin;
        if (heading) {
          const spacer = readPreviewSpacer(el);
          previewPadding += spacer;
          // Match the middle of the first line of text, as the font sizes differ.
          const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 0;
          top += spacer + (lineHeight - view.defaultLineHeight) / 2;
        }
        while (spacerIndex < editorSpacers.length && editorSpacers[spacerIndex].pos <= pos) {
          editorPadding += editorSpacers[spacerIndex++].height;
        }
        blocks.push({
          el,
          pos,
          heading,
          editor: editorOrigin + lineTextTop(view, pos) - editorPadding,
          preview: top - previewPadding,
        });
      }

      const tail = readPreviewSpacer(preview);
      const lastBlock = preview.lastElementChild?.getBoundingClientRect();
      const style = getComputedStyle(preview);
      const end = {
        editor: view.contentHeight - editorSpacers.reduce((sum, spacer) => sum + spacer.height, 0),
        preview:
          (lastBlock ? lastBlock.bottom - previewOrigin : 0) +
          parseFloat(style.paddingBottom) -
          tail -
          previewPadding,
      };

      const headings = blocks.filter((block) => block.heading);
      // Stacked panes (narrow windows) have no shared rows to line up.
      const sideBySide = Math.abs(previewRect.top - scrollerTop) < 2;
      const rows = alignRows([...headings, end], sideBySide ? MAX_SPACER_PX : 0);

      // Blocks inside a levelled section scroll with it pixel for pixel, so
      // headings stay level; uneven sections follow every block they contain.
      const raw: ScrollAnchor[] = [];
      const added = { editor: 0, preview: 0 };
      let row = 0;
      for (const block of blocks) {
        if (block.heading) {
          added.editor += rows[row].editor;
          added.preview += rows[row].preview;
          row++;
        } else if (sideBySide && rows[row].aligned) continue;
        raw.push({ editor: block.editor + added.editor, preview: block.preview + added.preview });
      }
      anchors = normalizeAnchors(raw);

      const viewportTop = preview.scrollTop;
      let shiftAbove = 0;
      headings.forEach(({ el, preview: natural }, index) => {
        const change = rows[index].preview - readPreviewSpacer(el);
        if (natural < viewportTop) shiftAbove += change;
        writePreviewSpacer(el, rows[index].preview);
      });
      const lastRow = rows[rows.length - 1];
      writePreviewSpacer(preview, lastRow.preview);
      // CodeMirror holds its own scroll position; the preview needs help.
      if (shiftAbove !== 0 && viewportTop > 0 && leader === "preview") {
        setScroll("preview", preview, viewportTop + shiftAbove);
      }

      const spacers = headings.map(({ pos }, index) => ({ pos, height: rows[index].editor }));
      spacers.push({ pos: doc.length, height: lastRow.editor });
      writeSpacers(
        view,
        spacers.filter(({ height }) => height > 0),
      );
    };

    const setScroll = (pane: "editor" | "preview", el: HTMLElement, top: number) => {
      const clamped = Math.round(Math.min(Math.max(top, 0), maxScroll(el)));
      if (Math.abs(el.scrollTop - clamped) < 1) return;
      expected[pane] = clamped;
      el.scrollTop = clamped;
    };

    const syncFrom = (source: "editor" | "preview") => {
      if (!view || !preview) return;
      const scroller = view.scrollDOM;
      const [from, to, target] =
        source === "editor"
          ? [scroller, preview, "preview" as const]
          : [preview, scroller, "editor" as const];
      if (from.scrollTop <= 0) return setScroll(target, to, 0);
      if (isAtBottom(from)) return setScroll(target, to, maxScroll(to));
      const end = { editor: scroller.scrollHeight, preview: preview.scrollHeight };
      setScroll(target, to, mapScroll(anchors, from.scrollTop, source, end));
    };

    const schedule = (source: "editor" | "preview") => {
      pending = source;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const from = pending;
        pending = null;
        if (needsAlign && view && preview) {
          needsAlign = false;
          align(view, preview);
        }
        if (from) syncFrom(from);
      });
    };

    const onScroll = (pane: "editor" | "preview") => (event: Event) => {
      const el = event.currentTarget as HTMLElement;
      if (expected[pane] >= 0 && Math.abs(el.scrollTop - expected[pane]) <= ECHO_TOLERANCE_PX) {
        expected[pane] = -1;
        return;
      }
      expected[pane] = -1;
      leader = pane;
      schedule(pane);
    };
    const onEditorScroll = onScroll("editor");
    const onPreviewScroll = onScroll("preview");

    // Layout changes (re-render, Mermaid diagrams, images, resizing) move the anchors.
    const invalidate = () => {
      window.clearTimeout(settleTimer);
      needsAlign = true;
      schedule(leader);
    };
    const onEditorLayout = (event: Event) => {
      if ((event as CustomEvent<boolean>).detail) lastEdit = performance.now();
      const wait = lastEdit + TYPING_SETTLE_MS - performance.now();
      window.clearTimeout(settleTimer);
      if (wait > 0) settleTimer = window.setTimeout(invalidate, wait);
      else invalidate();
    };
    // Folding in one pane moves the other to match, never the pane being clicked.
    const onFoldClick = (event: Event) => {
      const target = event.target as Element;
      if (target.closest(`.${FOLD_TOGGLE_CLASS}`)) leader = "preview";
      else if (target.closest(".cm-foldGutter, .cm-foldPlaceholder")) leader = "editor";
    };
    // Zooming rescales the preview's content without resizing the preview itself.
    const onZoom = (event: Event) => {
      const { anchoredPane } = (event as CustomEvent<DocumentZoomDetail>).detail;
      if (anchoredPane) leader = anchoredPane;
      invalidate();
    };
    const mutationObserver = new MutationObserver(invalidate);
    const resizeObserver = new ResizeObserver(invalidate);

    let attached = false;
    let retry = 0;
    const attach = () => {
      if (!resolve()) {
        retry = requestAnimationFrame(attach);
        return;
      }
      attached = true;
      view!.scrollDOM.addEventListener("scroll", onEditorScroll, { passive: true });
      preview!.addEventListener("scroll", onPreviewScroll, { passive: true });
      preview!.addEventListener("load", invalidate, true); // images finishing load
      mutationObserver.observe(preview!, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class"], // sections folding and unfolding
      });
      container.addEventListener("click", onFoldClick, true);
      resizeObserver.observe(preview!);
      resizeObserver.observe(view!.scrollDOM);
      container.addEventListener(EDITOR_LAYOUT_EVENT, onEditorLayout);
      container.addEventListener(DOCUMENT_ZOOM_EVENT, onZoom);
      schedule("editor");
    };
    attach();

    return () => {
      cancelAnimationFrame(retry);
      cancelAnimationFrame(frame);
      window.clearTimeout(settleTimer);
      mutationObserver.disconnect();
      resizeObserver.disconnect();
      if (attached) {
        view?.scrollDOM.removeEventListener("scroll", onEditorScroll);
        preview?.removeEventListener("scroll", onPreviewScroll);
        preview?.removeEventListener("load", invalidate, true);
        container.removeEventListener("click", onFoldClick, true);
        container.removeEventListener(EDITOR_LAYOUT_EVENT, onEditorLayout);
        container.removeEventListener(DOCUMENT_ZOOM_EVENT, onZoom);
        // The spacing only makes sense side by side.
        if (view?.dom.isConnected) writeSpacers(view, []);
        if (preview) {
          writePreviewSpacer(preview, 0);
          for (const el of Array.from(preview.children)) writePreviewSpacer(el as HTMLElement, 0);
        }
      }
    };
  }, [containerRef, enabled]);
};
