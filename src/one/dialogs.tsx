// Dialogs that sit over the one window: confirm, password, theme picker, theme editor.
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Lock, Moon, RotateCcw, Save, Sun } from "lucide-react";
import type { Palette, Theme } from "../api/types";
import { useApp } from "../store";
import {
  DEFAULT_DARK,
  DEFAULT_LIGHT,
  PALETTE_FIELDS,
  allThemes,
  normalizeHex,
  paletteCssVars,
  paletteFor,
  sanitizeTheme,
  uniqueThemeId,
} from "../themes";

export function Modal({
  width,
  height,
  labelledBy,
  onClose,
  children,
}: {
  width: number;
  height?: number;
  labelledBy?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fp-modal-back"
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="fp-dialog" style={{ width, maxWidth: "calc(100vw - 32px)", height }} role="document">
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  title,
  text,
  confirmLabel,
  cancelLabel = "Cancel",
  danger,
  onConfirm,
  onCancel,
}: {
  title: string;
  text: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal width={400} labelledBy="fp-confirm-title" onClose={onCancel}>
      <div className="fp-dialog-body">
        <h2 id="fp-confirm-title" className="fp-dialog-title">
          {title}
        </h2>
        <p className="fp-dialog-text">{text}</p>
        <div className="fp-dialog-actions">
          <button className="fp-btn fp-btn-ghost" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            className={`fp-btn ${danger ? "fp-btn-danger" : "fp-btn-primary"}`}
            autoFocus
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function PasswordDialog({
  fileName,
  error,
  busy,
  onSubmit,
  onCancel,
}: {
  fileName: string;
  error: string;
  busy?: boolean;
  onSubmit: (password: string) => void | Promise<void>;
  onCancel: () => void;
}) {
  const [pw, setPw] = useState("");
  return (
    <Modal width={420} labelledBy="fp-pw-title" onClose={onCancel}>
      <div className="fp-dialog-body">
        <span className="fp-dialog-ic">
          <Lock size={24} />
        </span>
        <h2 id="fp-pw-title" className="fp-dialog-title">
          Enter the password
        </h2>
        <p className="fp-dialog-text">{fileName ? `${fileName} is locked. Type its password to open it.` : "This file is locked. Type its password to open it."}</p>
        <div className="fp-field">
          <label className="fp-label" htmlFor="fp-pw-input">
            Password
          </label>
          <input
            id="fp-pw-input"
            className="fp-input"
            type="password"
            autoFocus
            autoComplete="off"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            placeholder="Archive password"
            onKeyDown={(e) => {
              if (e.key === "Enter") void onSubmit(pw);
            }}
          />
          <span className="fp-help">FilePool does not save passwords.</span>
          {error && (
            <span className="fp-error-line" role="alert">
              {error}
            </span>
          )}
        </div>
        <div className="fp-dialog-actions">
          <button className="fp-btn fp-btn-ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button className="fp-btn fp-btn-primary" disabled={busy} onClick={() => void onSubmit(pw)}>
            Open archive
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Quick theme picker (header Theme button). Saves at once. */
export function ThemeDialog({ onClose }: { onClose: () => void }) {
  const settings = useApp((s) => s.settings);
  const saveSettings = useApp((s) => s.saveSettings);
  const [error, setError] = useState("");
  if (!settings) return null;
  const variant = settings.appearance.theme_variant;
  const themes = allThemes(settings.custom_themes);
  const pick = async (themeId: string, nextVariant: "dark" | "light") => {
    setError("");
    const next = { ...settings, appearance: { ...settings.appearance, theme_id: themeId, theme_variant: nextVariant } };
    const res = await saveSettings(next);
    if (!res.ok) setError(res.error ?? "FilePool could not save this theme.");
  };
  return (
    <Modal width={720} labelledBy="fp-theme-title" onClose={onClose}>
      <div className="fp-dialog-body">
        <div className="fp-dialog-head">
          <h2 id="fp-theme-title" className="fp-dialog-title">
            Theme
          </h2>
          <button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
        <p className="fp-dialog-text">Pick a mode, then a theme. FilePool saves it for you.</p>
        <div className="fp-seg" role="group" aria-label="Mode">
          <button
            className={`fp-seg-btn${variant === "light" ? " fp-seg-picked" : ""}`}
            aria-pressed={variant === "light"}
            onClick={() => void pick(settings.appearance.theme_id, "light")}
          >
            <Sun size={15} /> Light
          </button>
          <button
            className={`fp-seg-btn${variant === "dark" ? " fp-seg-picked" : ""}`}
            aria-pressed={variant === "dark"}
            onClick={() => void pick(settings.appearance.theme_id, "dark")}
          >
            <Moon size={15} /> Dark
          </button>
        </div>
        {error && (
          <p className="fp-error-line" role="alert">
            {error}
          </p>
        )}
        <span className="fp-meta">{themes.length} THEMES · LIGHT AND DARK MODE</span>
        <div className="fp-theme-grid">
          {themes.map((t) => {
            const p = paletteFor(t, variant);
            const active = t.id === settings.appearance.theme_id;
            return (
              <button
                key={t.id}
                className={`fp-theme-card${active ? " fp-theme-picked" : ""}`}
                aria-pressed={active}
                title={t.name}
                onClick={() => void pick(t.id, variant)}
              >
                <ThemeSwatch palette={p} />
                <span className="fp-theme-name">{t.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}

export function ThemeSwatch({ palette }: { palette: Palette }) {
  return (
    <span className="fp-swatch" style={{ background: palette.bg }}>
      <span className="fp-swatch-panel" style={{ background: palette.panel, borderColor: palette.border }}>
        <span className="fp-swatch-line" style={{ background: palette.text }} />
        <span className="fp-swatch-line fp-swatch-line-short" style={{ background: palette.text_secondary }} />
        <span className="fp-swatch-accent" style={{ background: palette.accent }} />
      </span>
    </span>
  );
}

/** Theme editor for Settings › Themes. Saves into the settings draft. */
export function ThemeEditorDialog({
  initial,
  isNew,
  existingIds,
  onSave,
  onCancel,
}: {
  initial: Theme;
  isNew: boolean;
  existingIds: string[];
  onSave: (theme: Theme) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial.name);
  const [idInput, setIdInput] = useState(initial.id);
  const [variant, setVariant] = useState<"dark" | "light">("light");
  const [dark, setDark] = useState<Palette>({ ...initial.dark });
  const [light, setLight] = useState<Palette>({ ...initial.light });
  const [draftHex, setDraftHex] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const palette = variant === "dark" ? dark : light;
  const setPalette = variant === "dark" ? setDark : setLight;
  const previewStyle = useMemo(() => paletteCssVars(palette) as CSSProperties, [palette]);

  const updateField = (key: keyof Palette, value: string) => setPalette((p) => ({ ...p, [key]: value }));

  const save = () => {
    const cleanName = name.trim();
    if (!cleanName) {
      setError("Enter a theme name.");
      return;
    }
    const id = isNew ? uniqueThemeId(idInput.trim() || cleanName, existingIds) : initial.id;
    const candidate = sanitizeTheme({ id, name: cleanName, dark, light });
    if (!candidate) {
      setError("The theme ID must contain letters, numbers, '-' or '_'.");
      return;
    }
    onSave(candidate);
  };

  return (
    <Modal width={760} labelledBy="fp-theme-editor-title" onClose={onCancel}>
      <div className="fp-dialog-body fp-scroll-y">
        <div className="fp-dialog-head">
          <h2 id="fp-theme-editor-title" className="fp-dialog-title">
            {isNew ? "New custom theme" : `Edit theme: ${initial.name}`}
          </h2>
          <button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={onCancel}>
            Cancel
          </button>
        </div>
        <div className="fp-grid-2">
          <div className="fp-field">
            <label className="fp-label">Theme name</label>
            <input className="fp-input" value={name} maxLength={48} onChange={(e) => setName(e.target.value)} placeholder="My theme" />
          </div>
          <div className="fp-field">
            <label className="fp-label">Theme ID</label>
            <input className="fp-input" value={isNew ? idInput : initial.id} disabled={!isNew} maxLength={48} onChange={(e) => setIdInput(e.target.value)} />
            <span className="fp-help">Letters, numbers, '-' and '_'.</span>
          </div>
        </div>
        <div className="fp-inline">
          <div className="fp-seg" role="group" aria-label="Palette">
            <button
              className={`fp-seg-btn${variant === "light" ? " fp-seg-picked" : ""}`}
              onClick={() => {
                setVariant("light");
                setDraftHex({});
              }}
            >
              Light palette
            </button>
            <button
              className={`fp-seg-btn${variant === "dark" ? " fp-seg-picked" : ""}`}
              onClick={() => {
                setVariant("dark");
                setDraftHex({});
              }}
            >
              Dark palette
            </button>
          </div>
          <span className="fp-spacer" />
          <button
            className="fp-btn fp-btn-secondary fp-btn-sm"
            onClick={() => {
              setPalette({ ...(variant === "dark" ? DEFAULT_DARK : DEFAULT_LIGHT) });
              setDraftHex({});
            }}
          >
            <RotateCcw size={14} /> Reset {variant} palette
          </button>
        </div>
        <div className="fp-grid-2">
          <div className="fp-color-grid">
            {PALETTE_FIELDS.map((f) => {
              const value = palette[f.key];
              const shown = draftHex[f.key] ?? value;
              return (
                <div className="fp-color-row" key={f.key}>
                  <span className="fp-color-label">{f.label}</span>
                  <input
                    type="color"
                    className="fp-color"
                    value={value}
                    aria-label={`${f.label} color picker`}
                    onChange={(e) => {
                      updateField(f.key, e.target.value);
                      setDraftHex((d) => ({ ...d, [f.key]: e.target.value }));
                    }}
                  />
                  <input
                    className="fp-input fp-color-hex"
                    value={shown}
                    spellCheck={false}
                    aria-label={`${f.label} hex value`}
                    onChange={(e) => {
                      const text = e.target.value;
                      setDraftHex((d) => ({ ...d, [f.key]: text }));
                      const hex = normalizeHex(text);
                      if (hex) updateField(f.key, hex);
                    }}
                    onBlur={() =>
                      setDraftHex((d) => {
                        const next = { ...d };
                        delete next[f.key];
                        return next;
                      })
                    }
                  />
                </div>
              );
            })}
          </div>
          <div className="fp-preview" style={previewStyle}>
            <div className="fp-preview-title" style={{ color: "var(--text)" }}>
              {name || "Theme preview"}
            </div>
            <div className="fp-preview-panel" style={{ background: "var(--panel)", borderColor: "var(--border)" }}>
              <div style={{ color: "var(--text)", fontWeight: 600 }}>Panel title</div>
              <div style={{ color: "var(--text-secondary)", fontSize: 13 }}>Secondary text on a panel surface.</div>
              <div className="fp-inline">
                <span className="fp-preview-btn" style={{ background: "var(--accent)", color: "var(--accent-text)" }}>
                  Primary
                </span>
                <span className="fp-preview-btn" style={{ background: "var(--button)", color: "var(--button-text)", borderColor: "var(--border)" }}>
                  Button
                </span>
              </div>
              <div className="fp-inline">
                <span className="fp-preview-dot" style={{ background: "var(--success)" }} /> Success
                <span className="fp-preview-dot" style={{ background: "var(--warning)" }} /> Warning
                <span className="fp-preview-dot" style={{ background: "var(--error)" }} /> Error
              </div>
            </div>
            <div className="fp-preview-strip" style={{ background: "var(--sidebar)", color: "var(--text-secondary)" }}>
              Secondary surface
            </div>
            <div className="fp-preview-strip" style={{ background: "var(--elevated)", borderColor: "var(--border)" }}>
              Elevated input on {variant} background
            </div>
          </div>
        </div>
        {error && (
          <p className="fp-error-line" role="alert">
            {error}
          </p>
        )}
        <div className="fp-dialog-actions">
          <span className="fp-help fp-grow">Invalid hex values are ignored. Both palettes are saved with the theme.</span>
          <button className="fp-btn fp-btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button className="fp-btn fp-btn-primary" onClick={save}>
            <Save size={15} /> Save theme
          </button>
        </div>
      </div>
    </Modal>
  );
}
