import { type DependencyList, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from './api';

export interface Query<T> {
  /** The latest result; kept while a newer one loads. */
  data: T | undefined;
  error: string | undefined;
  retry(): void;
}

/** Runs `query` whenever `deps` change and ignores results that arrive out of order. */
export function useQuery<T>(query: () => Promise<T>, deps: DependencyList): Query<T> {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let isCurrent = true;
    query().then(
      (data) => isCurrent && setState({ data }),
      (error: unknown) => isCurrent && setState(({ data }) => ({ data, error: errorMessage(error) })),
    );
    return () => {
      isCurrent = false;
    };
  }, [...deps, attempt]);

  return { data: state.data, error: state.error, retry };
}

const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export interface Draft<T> {
  /** The stored record with the edits applied. */
  values: T;
  /** Only the fields that differ from the stored record. */
  changes: Partial<T>;
  isDirty: boolean;
  edit(update: Partial<T>): void;
  reset(): void;
  /** Call with the saved record after saving `changes`. Fields edited in the meantime stay as they are. */
  commit(saved: T): void;
}

/** Unsaved edits on top of a stored record. Fields that were not edited keep following live updates. */
export function useDraft<T extends object>(stored: T): Draft<T> {
  const [draft, setDraft] = useState<Partial<T>>({});
  const keys = Object.keys(draft) as (keyof T)[];
  const changed = keys.filter((key) => !isSame(draft[key], stored[key]));
  const changes = Object.fromEntries(changed.map((key) => [key, draft[key]])) as Partial<T>;

  // An edit equal to the stored value is no longer an edit, so that later updates show again.
  useEffect(() => {
    if (changed.length < keys.length) setDraft(changes);
  });

  return {
    values: { ...stored, ...draft },
    changes,
    isDirty: changed.length > 0,
    edit: (update) => setDraft((current) => ({ ...current, ...update })),
    reset: () => setDraft({}),
    commit: (saved) =>
      setDraft((current) => ({
        ...current,
        ...Object.fromEntries(
          changed.filter((key) => isSame(current[key], changes[key])).map((key) => [key, saved[key]]),
        ),
      })),
  };
}

/** Brings the element with the id `target.id` into view once `isReady`, and again for each new `target`. */
export function useScrollTo(target: { id: string } | undefined, isReady: boolean): void {
  useEffect(() => {
    if (target && isReady) document.getElementById(target.id)?.scrollIntoView({ block: 'center' });
  }, [target, isReady]);
}

/** Stays true for `exitMs` after `open` turns false, so that an exit animation can play. */
export function usePresence(open: boolean, exitMs = 180): boolean {
  const [isLingering, setIsLingering] = useState(open);
  useEffect(() => {
    if (open) {
      setIsLingering(true);
      return;
    }
    const timer = setTimeout(() => setIsLingering(false), exitMs);
    return () => clearTimeout(timer);
  }, [open, exitMs]);
  return open || isLingering;
}

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]';

/** Open overlays, topmost last. Only the topmost one reacts to the keyboard. */
const overlays: symbol[] = [];

/** Escape to close, a Tab focus trap, and focus restoration for a modal or drawer. */
export function useOverlay(open: boolean, panelRef: RefObject<HTMLElement | null>, onClose: () => void): void {
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    const id = Symbol('overlay');
    overlays.push(id);
    const previousFocus = document.activeElement;
    (panel.querySelector<HTMLElement>('[data-autofocus]') ?? panel).focus();

    const onKeyDown = (event: KeyboardEvent) => {
      // defaultPrevented: the overlay above this one may have closed on this very event.
      if (event.defaultPrevented || event.isComposing || overlays.at(-1) !== id) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        closeRef.current();
      } else if (event.key === 'Tab') {
        const focusable = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent);
        const first = focusable[0];
        const last = focusable.at(-1);
        const active = document.activeElement;
        if (!first || !last) {
          event.preventDefault();
        } else if (event.shiftKey ? active === first || active === panel : active === last) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (!panel.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      overlays.splice(overlays.indexOf(id), 1);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [open, panelRef]);
}
