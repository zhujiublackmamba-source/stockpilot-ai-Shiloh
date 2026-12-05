import { useEffect, useRef } from 'react';

type Handler = (e: KeyboardEvent) => void;

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

/**
 * Global keyboard shortcuts.
 * Keys: single characters ('j', '?', '/'), 'Escape', 'ArrowDown', or 'mod+k' (⌘ on macOS, Ctrl elsewhere).
 * Plain-key shortcuts never fire while the user is typing in a field; `mod+` and Escape always do.
 */
export function useHotkeys(map: Record<string, Handler>, enabled = true) {
  const ref = useRef(map);
  ref.current = map;

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (e.altKey) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const combo = mod ? `mod+${key}` : key;
      const handler = ref.current[combo];
      if (!handler) return;
      if (!mod && key !== 'Escape' && isTyping(e.target)) return;
      handler(e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
