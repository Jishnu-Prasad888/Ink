// Maps between editor and preview scroll offsets using blocks that appear in
// both panes, and works out the spacing that puts matching headings on one row.

/** The same block's offset within each pane's scroll content, in px. */
export interface ScrollAnchor {
  editor: number;
  preview: number;
}

/**
 * Keeps anchors strictly increasing in both panes so interpolation is well
 * defined. Anchors arrive in document order; out-of-order or zero-height ones
 * are dropped.
 */
export const normalizeAnchors = (anchors: ScrollAnchor[]): ScrollAnchor[] => {
  const result: ScrollAnchor[] = [];
  for (const anchor of anchors) {
    const last = result[result.length - 1] ?? { editor: 0, preview: 0 };
    if (anchor.editor > last.editor && anchor.preview > last.preview) result.push(anchor);
  }
  return result;
};

/** Converts an offset in one pane to the other, pinning both ends of the document. */
export const mapScroll = (
  anchors: ScrollAnchor[],
  value: number,
  from: keyof ScrollAnchor,
  end: ScrollAnchor,
) => {
  const to = from === "editor" ? "preview" : "editor";
  const table = normalizeAnchors([...anchors, end]);
  let previous: ScrollAnchor = { editor: 0, preview: 0 };
  if (value <= 0) return 0;
  for (const anchor of table) {
    if (value < anchor[from]) {
      const ratio = (value - previous[from]) / (anchor[from] - previous[from]);
      return previous[to] + (anchor[to] - previous[to]) * ratio;
    }
    previous = anchor;
  }
  return previous[to];
};

/**
 * Space to add above each row so it sits level in both panes, given the rows'
 * unpadded offsets. Sections whose heights differ by more than `limit` (a tall
 * diagram, say) are left alone rather than opening a huge gap.
 */
export const alignRows = (rows: ScrollAnchor[], limit: number) => {
  let previous: ScrollAnchor = { editor: 0, preview: 0 };
  return rows.map((row) => {
    const difference = Math.round(row.preview - previous.preview - (row.editor - previous.editor));
    previous = row;
    const aligned = Math.abs(difference) <= limit;
    return {
      aligned,
      editor: aligned ? Math.max(difference, 0) : 0,
      preview: aligned ? Math.max(-difference, 0) : 0,
    };
  });
};
