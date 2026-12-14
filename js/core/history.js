// Undo/redo as JSON snapshots. Simple, and impossible to get out of step with the document.
export class History {
  constructor(limit = 200) {
    this.limit = limit;
    this.clear();
  }
  clear() { this.past = []; this.future = []; }
  /** entry = { doc: string, sel: string[], label } describing the state before a change. */
  push(entry) {
    this.past.push(entry);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }
  undo(current) { return this.#step(this.past, this.future, current); }
  redo(current) { return this.#step(this.future, this.past, current); }
  #step(from, to, current) {
    const e = from.pop();
    if (!e) return null;
    to.push({ ...current, label: e.label });
    return e;
  }
}
