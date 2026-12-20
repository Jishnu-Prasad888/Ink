import { StateEffect, StateField, type Extension } from "@codemirror/state";
import { BlockType, Decoration, EditorView, WidgetType } from "@codemirror/view";

/** Fired on the editor's DOM when line heights or positions change. */
export const EDITOR_LAYOUT_EVENT = "ink:editor-layout";

export interface EditorSpacer {
  /** Document position: the start of a heading's line, or the document's end. */
  pos: number;
  height: number;
}

class SpacerWidget extends WidgetType {
  constructor(readonly height: number) {
    super();
  }
  eq(other: SpacerWidget) {
    return other.height === this.height;
  }
  get estimatedHeight() {
    return this.height;
  }
  toDOM() {
    const spacer = document.createElement("div");
    spacer.style.height = `${this.height}px`;
    spacer.setAttribute("aria-hidden", "true");
    return spacer;
  }
}

const setSpacers = StateEffect.define<EditorSpacer[]>();

const spacerField = StateField.define({
  create: () => Decoration.none,
  update: (spacers, transaction) => {
    let next = spacers.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(setSpacers)) continue;
      const end = transaction.state.doc.length;
      next = Decoration.set(
        effect.value.map(({ pos, height }) =>
          Decoration.widget({
            widget: new SpacerWidget(height),
            block: true,
            side: pos === end ? 1 : -1,
          }).range(pos),
        ),
        true,
      );
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export const rowAlignment: Extension = [
  spacerField,
  EditorView.updateListener.of((update) => {
    if (update.heightChanged || update.docChanged) {
      update.view.dom.dispatchEvent(
        new CustomEvent(EDITOR_LAYOUT_EVENT, { bubbles: true, detail: update.docChanged }),
      );
    }
  }),
];

export const readSpacers = (view: EditorView): EditorSpacer[] => {
  const spacers: EditorSpacer[] = [];
  view.state.field(spacerField, false)?.between(0, view.state.doc.length, (pos, _to, value) => {
    spacers.push({ pos, height: (value.spec.widget as SpacerWidget).height });
  });
  return spacers;
};

/** Replaces all spacers; does nothing when they already match. */
export const writeSpacers = (view: EditorView, spacers: EditorSpacer[]) => {
  const current = readSpacers(view);
  const unchanged =
    current.length === spacers.length &&
    current.every(
      (spacer, i) => spacer.pos === spacers[i].pos && spacer.height === spacers[i].height,
    );
  if (!unchanged) view.dispatch({ effects: setSpacers.of(spacers) });
};

/** Top of a line's own text, below any spacer attached to it, in document coordinates. */
export const lineTextTop = (view: EditorView, pos: number) => {
  const block = view.lineBlockAt(pos);
  if (!Array.isArray(block.type)) return block.top;
  return (block.type.find((part) => part.type === BlockType.Text) ?? block).top;
};
