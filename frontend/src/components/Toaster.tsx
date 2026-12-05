import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, BellRing, CheckCircle2, Info, X } from 'lucide-react';
import { useStore } from '../store/store';
import type { Toast } from '../store/store';

const STYLE: Record<Toast['kind'], { icon: typeof Info; color: string; border: string }> = {
  success: { icon: CheckCircle2, color: 'text-emerald-400', border: 'border-emerald-500/30' },
  error: { icon: AlertTriangle, color: 'text-red-400', border: 'border-red-500/30' },
  info: { icon: Info, color: 'text-blue-400', border: 'border-blue-500/30' },
  alert: { icon: BellRing, color: 'text-yellow-400', border: 'border-yellow-500/40' },
};

function ToastItem({ toast }: { toast: Toast }) {
  const dismiss = useStore((s) => s.dismissToast);
  const { icon: Icon, color, border } = STYLE[toast.kind];

  useEffect(() => {
    // Alerts and errors stay longer — they are the ones worth reading.
    const ttl = toast.kind === 'alert' ? 12_000 : toast.kind === 'error' ? 7_000 : 4_000;
    const timer = setTimeout(() => dismiss(toast.id), ttl);
    return () => clearTimeout(timer);
  }, [toast.id, toast.kind, dismiss]);

  return (
    <motion.div
      layout
      role={toast.kind === 'error' || toast.kind === 'alert' ? 'alert' : 'status'}
      initial={{ opacity: 0, y: 16, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: 24 }}
      transition={{ duration: 0.18 }}
      className={`pointer-events-auto flex items-start gap-2.5 w-full bg-[#1b1d22] border ${border} rounded-xl px-3.5 py-3 shadow-2xl shadow-black/50`}
    >
      <Icon className={`w-4 h-4 mt-0.5 flex-shrink-0 ${color}`} />
      <div className="flex-1 min-w-0">
        <div className="text-xs font-semibold text-white break-words">{toast.title}</div>
        {toast.body && <div className="text-[11px] text-gray-400 mt-0.5 break-words">{toast.body}</div>}
      </div>
      <button
        onClick={() => dismiss(toast.id)}
        aria-label="Dismiss"
        className="p-0.5 -m-0.5 text-gray-500 hover:text-white transition-colors"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </motion.div>
  );
}

export function Toaster() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div
      aria-live="polite"
      className="fixed z-[90] pointer-events-none flex flex-col gap-2 w-[calc(100%-1.5rem)] max-w-sm left-1/2 -translate-x-1/2 top-3 md:top-auto md:left-auto md:translate-x-0 md:right-4 md:bottom-4"
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} />
        ))}
      </AnimatePresence>
    </div>
  );
}
