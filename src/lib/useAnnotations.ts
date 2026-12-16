import { useCallback, useRef, useState } from 'react';
import type { Ann } from '../types';

/** Annotation list with undo / redo history and a "dirty" flag. */
export function useAnnotations() {
  const [anns, setAnns] = useState<Ann[]>([]);
  const ref = useRef<Ann[]>([]);
  const past = useRef<Ann[][]>([]);
  const future = useRef<Ann[][]>([]);
  const lastSnap = useRef(0);
  const [, tick] = useState(0);
  const [dirty, setDirty] = useState(false);

  const commit = useCallback((next: Ann[]) => {
    ref.current = next;
    setAnns(next);
  }, []);

  /** Store the current state so the next change can be undone. */
  const snapshot = useCallback(() => {
    past.current.push(ref.current);
    if (past.current.length > 300) past.current.shift();
    future.current = [];
    lastSnap.current = Date.now();
    setDirty(true);
    tick((n) => n + 1);
  }, []);

  /** Like snapshot, but only when the previous snapshot is older than `ms` (for sliders, colours, nudging). */
  const snapshotSoon = useCallback(
    (ms = 700) => {
      if (Date.now() - lastSnap.current > ms) snapshot();
      else lastSnap.current = Date.now();
    },
    [snapshot],
  );

  const add = useCallback(
    (a: Ann) => {
      snapshot();
      commit([...ref.current, a]);
    },
    [commit, snapshot],
  );

  /** Change without creating a history entry (call snapshot first). */
  const patch = useCallback(
    (id: string, p: Partial<Ann>) => {
      commit(ref.current.map((a) => (a.id === id ? ({ ...a, ...p } as Ann) : a)));
      setDirty(true);
    },
    [commit],
  );

  const replace = useCallback(
    (a: Ann) => {
      commit(ref.current.map((x) => (x.id === a.id ? a : x)));
      setDirty(true);
    },
    [commit],
  );

  const remove = useCallback(
    (id: string) => {
      snapshot();
      commit(ref.current.filter((a) => a.id !== id));
    },
    [commit, snapshot],
  );

  const clear = useCallback(() => {
    if (!ref.current.length) return;
    snapshot();
    commit([]);
  }, [commit, snapshot]);

  const undo = useCallback(() => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(ref.current);
    commit(prev);
    setDirty(true);
    tick((n) => n + 1);
  }, [commit]);

  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(ref.current);
    commit(next);
    setDirty(true);
    tick((n) => n + 1);
  }, [commit]);

  /** Load a fresh list (new file) and reset history. */
  const reset = useCallback(
    (list: Ann[]) => {
      past.current = [];
      future.current = [];
      commit(list);
      setDirty(false);
      tick((n) => n + 1);
    },
    [commit],
  );

  return {
    anns,
    get current() {
      return ref.current;
    },
    dirty,
    setDirty,
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
    snapshot,
    snapshotSoon,
    add,
    patch,
    replace,
    remove,
    clear,
    undo,
    redo,
    reset,
  };
}

export type AnnStore = ReturnType<typeof useAnnotations>;
