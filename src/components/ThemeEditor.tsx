import { useMemo, useState, type CSSProperties } from "react";
import { RotateCcw, Save, X } from "lucide-react";
import type { Palette, Theme } from "../api/types";
import {
  DEFAULT_DARK,
  DEFAULT_LIGHT,
  PALETTE_FIELDS,
  normalizeHex,
  paletteCssVars,
  sanitizeTheme,
  uniqueThemeId,
} from "../themes";

export function ThemeEditor({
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
  const [variant, setVariant] = useState<"dark" | "light">("dark");
  const [dark, setDark] = useState<Palette>({ ...initial.dark });
  const [light, setLight] = useState<Palette>({ ...initial.light });
  const [draftHex, setDraftHex] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const palette = variant === "dark" ? dark : light;
  const setPalette = variant === "dark" ? setDark : setLight;

  const updateField = (key: keyof Palette, value: string) => {
    setPalette((p) => ({ ...p, [key]: value }));
  };

  const previewStyle = useMemo(() => paletteCssVars(palette) as CSSProperties, [palette]);

  const resetVariant = () => {
    setPalette({ ...(variant === "dark" ? DEFAULT_DARK : DEFAULT_LIGHT) });
    setDraftHex({});
  };

  const save = () => {
    const cleanName = name.trim();
    if (!cleanName) {
      setError("Enter a theme name.");
      return;
    }
    const id = isNew ? uniqueThemeId(idInput.trim() || cleanName, existingIds) : initial.id;
    const candidate = sanitizeTheme({ id, name: cleanName, dark, light });
    if (!candidate) {
      setError("The theme id must contain letters, numbers, '-' or '_'.");
      return;
    }
    onSave(candidate);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Theme editor">
      <div className="modal">
        <div className="row-between">
          <h2>{isNew ? "New custom theme" : `Edit theme: ${initial.name}`}</h2>
          <button className="icon-btn" onClick={onCancel} title="Close">
            <X size={17} />
          </button>
        </div>

        <div className="grid grid-2">
          <div className="field">
            <label>Theme name</label>
            <input className="input" value={name} maxLength={48} onChange={(e) => setName(e.target.value)} placeholder="My theme" />
          </div>
          <div className="field">
            <label>Theme ID</label>
            <input
              className="input"
              value={isNew ? idInput : initial.id}
              disabled={!isNew}
              maxLength={48}
              onChange={(e) => setIdInput(e.target.value)}
            />
            <span className="hint">
              {isNew ? "Letters, numbers, '-' and '_'. A unique suffix is added if the id is taken." : "The ID of an existing theme cannot change."}
            </span>
          </div>
        </div>

        <div className="row">
          <div className="tabs" style={{ marginBottom: 0, borderBottom: "none" }}>
            <button
              className={`tab${variant === "dark" ? " active" : ""}`}
              onClick={() => {
                setVariant("dark");
                setDraftHex({});
              }}
            >
              Dark palette
            </button>
            <button
              className={`tab${variant === "light" ? " active" : ""}`}
              onClick={() => {
                setVariant("light");
                setDraftHex({});
              }}
            >
              Light palette
            </button>
          </div>
          <div className="spacer" style={{ flex: 1 }} />
          <button className="btn small" onClick={resetVariant}>
            <RotateCcw size={13} /> Reset {variant} palette to defaults
          </button>
        </div>

        <div className="grid grid-2" style={{ alignItems: "start" }}>
          <div className="color-grid">
            {PALETTE_FIELDS.map((f) => {
              const value = palette[f.key];
              const shown = draftHex[f.key] ?? value;
              return (
                <div className="color-row" key={f.key}>
                  <span className="swatch-label" title={f.label}>
                    {f.label}
                  </span>
                  <input
                    type="color"
                    value={value}
                    aria-label={`${f.label} color picker`}
                    onChange={(e) => {
                      updateField(f.key, e.target.value);
                      setDraftHex((d) => ({ ...d, [f.key]: e.target.value }));
                    }}
                  />
                  <input
                    className="input"
                    value={shown}
                    spellCheck={false}
                    aria-label={`${f.label} hex value`}
                    onChange={(e) => {
                      const text = e.target.value;
                      setDraftHex((d) => ({ ...d, [f.key]: text }));
                      const hex = normalizeHex(text);
                      if (hex) updateField(f.key, hex);
                    }}
                    onBlur={() => {
                      setDraftHex((d) => {
                        const next = { ...d };
                        delete next[f.key];
                        return next;
                      });
                    }}
                  />
                </div>
              );
            })}
          </div>

          <div className="swatch-preview" style={previewStyle}>
            <div className="row-between">
              <b style={{ color: "var(--text)" }}>{name || "Theme preview"}</b>
              <span className="badge" style={{ background: "var(--accent)", color: "var(--accent-text)", borderColor: "transparent" }}>
                Accent
              </span>
            </div>
            <div style={{ background: "var(--panel)", border: "1px solid var(--border)", borderRadius: 8, padding: 10 }}>
              <div style={{ color: "var(--text)", fontWeight: 600, marginBottom: 4 }}>Panel title</div>
              <div style={{ color: "var(--text-secondary)", fontSize: 12, marginBottom: 8 }}>
                Secondary text on a panel surface.
              </div>
              <div className="row">
                <span className="btn primary" style={{ background: "var(--accent)", color: "var(--accent-text)", borderColor: "transparent" }}>
                  Primary
                </span>
                <span className="btn" style={{ background: "var(--button)", color: "var(--button-text)", borderColor: "var(--border)" }}>
                  Button
                </span>
              </div>
            </div>
            <div className="row">
              <span className="badge ok" style={{ color: "var(--success)" }}>
                Success
              </span>
              <span className="badge warn" style={{ color: "var(--warning)" }}>
                Warning
              </span>
              <span className="badge err" style={{ color: "var(--error)" }}>
                Error
              </span>
              <span className="badge" style={{ background: "var(--selection)", color: "var(--text)" }}>
                Selected
              </span>
            </div>
            <div style={{ background: "var(--sidebar)", color: "var(--text-secondary)", borderRadius: 8, padding: 8, fontSize: 12 }}>
              Sidebar surface
            </div>
            <div style={{ background: "var(--elevated)", border: "1px solid var(--border)", borderRadius: 8, padding: 8, fontSize: 12 }}>
              Elevated input surface on {variant === "dark" ? "dark" : "light"} background
            </div>
          </div>
        </div>

        {error && <div className="banner error">{error}</div>}

        <div className="row-between">
          <span className="panel-sub">
            Invalid hex values are ignored. Both the dark and the light palette are saved with the theme.
          </span>
          <div className="row">
            <button className="btn" onClick={onCancel}>
              Cancel
            </button>
            <button className="btn primary" onClick={save}>
              <Save size={15} /> Save theme
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
