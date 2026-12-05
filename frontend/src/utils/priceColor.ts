import { useStore } from '../store/store';
import type { ColorScheme } from '../store/store';

/**
 * Up/down colour convention.
 *   green-up — US / international (default): green = up, red = down
 *   red-up   — mainland China / Taiwan / Japan: red = up, green = down
 * It is a user preference (Settings → Appearance), applied to every price,
 * chart, sparkline and heat-map tile in the app.
 */
const GREEN = { text: 'text-emerald-400', bg: 'bg-emerald-500/15', border: 'border-emerald-500/30', solid: 'bg-emerald-500', hex: '#10b981', rgb: '16,185,129' };
const RED = { text: 'text-red-400', bg: 'bg-red-500/15', border: 'border-red-500/30', solid: 'bg-red-500', hex: '#f43f5e', rgb: '244,63,94' };

export function financePalette(scheme: ColorScheme) {
  const up = scheme === 'red-up' ? RED : GREEN;
  const down = scheme === 'red-up' ? GREEN : RED;
  return { up, down };
}

export function useFinanceColors() {
  const scheme = useStore((s) => s.colorScheme);
  const { up, down } = financePalette(scheme);
  const pick = (value: number | null | undefined) => ((value ?? 0) >= 0 ? up : down);

  return {
    scheme,
    up,
    down,
    upColor: up.text,
    downColor: down.text,
    upHex: up.hex,
    downHex: down.hex,
    getColor: (v: number | null | undefined) => pick(v).text,
    getBg: (v: number | null | undefined) => pick(v).bg,
    getBorder: (v: number | null | undefined) => pick(v).border,
    getHex: (v: number | null | undefined) => pick(v).hex,
    /** rgba() fill whose strength scales with the size of the move (heat-map tiles). */
    heat: (pct: number | null | undefined, full = 4) => {
      if (pct == null) return 'rgba(255,255,255,0.04)';
      const alpha = 0.1 + Math.min(1, Math.abs(pct) / full) * 0.5;
      return `rgba(${pick(pct).rgb},${alpha.toFixed(2)})`;
    },
  };
}
