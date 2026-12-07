// © 2026 Sergio Santiago Bendaña Quesada. All rights reserved: no use, copy or reuse without written permission,
// and no use by AI or automated tools (training, datasets, retrieval, code generation, scraping). See LICENSE. bsketch-7f3a9c2e
// The editor's undo and redo steps. A step is the drawing as text (its elements and background). They are bounded
// by count and by size, so a big drawing edited many times can't fill the page's memory: past either limit the
// oldest steps go first (undo's, then the farthest redo's). The newest undo step always stays, so the last change
// can always be undone.

export const MAX_STEPS = 200;
export const MAX_CHARS = 64 * 1024 * 1024; // every step together (about 128 MB in memory)

export function createHistory({ maxSteps = MAX_STEPS, maxChars = MAX_CHARS } = {}) {
  const undo = [];
  const redo = [];
  let chars = 0;
  const add = (list, s) => {
    list.push(s);
    chars += s.length;
  };
  const take = (list, at) => {
    const [s] = list.splice(at, 1);
    chars -= s.length;
    return s;
  };
  function trim() {
    while (undo.length > maxSteps) take(undo, 0);
    while (chars > maxChars) {
      if (undo.length > 1) take(undo, 0);
      else if (redo.length) take(redo, 0);
      else break;
    }
  }
  return {
    // A step to undo to; it doesn't touch the redo steps (a new change clears them with clearRedo).
    push(s) {
      add(undo, s);
      trim();
    },
    pop: () => (undo.length ? take(undo, undo.length - 1) : null),
    pushRedo(s) {
      add(redo, s);
      trim();
    },
    popRedo: () => (redo.length ? take(redo, redo.length - 1) : null),
    clearRedo() {
      while (redo.length) take(redo, 0);
    },
    clear() {
      undo.length = 0;
      redo.length = 0;
      chars = 0;
    },
    get canUndo() { return undo.length > 0; },
    get canRedo() { return redo.length > 0; },
    get steps() { return undo.length + redo.length; },
    get chars() { return chars; },
  };
}
