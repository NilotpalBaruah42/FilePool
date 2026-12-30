import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { useApp } from "../store";

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismissToast);
  if (toasts.length === 0) return null;
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.kind === "success" && <CheckCircle2 size={16} color="var(--success)" />}
          {t.kind === "error" && <XCircle size={16} color="var(--error)" />}
          {t.kind === "warning" && <AlertTriangle size={16} color="var(--warning)" />}
          {t.kind === "info" && <Info size={16} color="var(--accent)" />}
          <div className="grow break">{t.text}</div>
          <button onClick={() => dismiss(t.id)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
