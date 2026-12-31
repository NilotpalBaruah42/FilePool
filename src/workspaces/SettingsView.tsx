import { useEffect, useMemo, useState, type ReactNode } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  FolderOpen,
  Info,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { api, errorText } from "../api/client";
import type { Settings, Theme } from "../api/types";
import { WORKSPACES } from "../api/types";
import { ThemeEditor } from "../components/ThemeEditor";
import { pickFolder } from "../components/ui";
import { useApp } from "../store";
import { allThemes, blankTheme, findTheme, sanitizeTheme, themeFromText, uniqueThemeId } from "../themes";
import { formatBytes, settingsEqual } from "../utils";

const SECTIONS = [
  { id: "general", label: "General" },
  { id: "appearance", label: "Appearance" },
  { id: "themes", label: "Themes" },
  { id: "layout", label: "Layout" },
  { id: "typography", label: "Typography" },
  { id: "files", label: "File Handling" },
  { id: "conversion", label: "Conversion" },
  { id: "compression", label: "Compression" },
  { id: "enhancement", label: "Enhancement" },
  { id: "archive", label: "Archive Management" },
  { id: "engine", label: "Processing Engine" },
  { id: "windows", label: "Windows Integration" },
  { id: "privacy", label: "Privacy & Security" },
  { id: "storage", label: "Storage & Temporary Files" },
  { id: "about", label: "About" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

function Row({ name, hint, children }: { name: string; hint?: string; children: ReactNode }) {
  return (
    <div className="field-row">
      <div className="info">
        <span className="name">{name}</span>
        {hint && <span className="hint">{hint}</span>}
      </div>
      <div className="control">{children}</div>
    </div>
  );
}

function Toggle({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />;
}

function Num({
  value,
  onChange,
  min,
  max,
  step,
  width,
  disabled,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  width?: number;
  disabled?: boolean;
}) {
  return (
    <input
      className="input num"
      style={{ width: width ?? 100 }}
      type="number"
      min={min}
      max={max}
      step={step ?? 1}
      disabled={disabled}
      value={Number.isFinite(value) ? value : 0}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}

function Range({
  value,
  min,
  max,
  onChange,
  format,
  disabled,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  disabled?: boolean;
}) {
  return (
    <>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        style={{ width: 150 }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="small muted" style={{ minWidth: 46, textAlign: "right" }}>
        {format ? format(value) : value}
      </span>
    </>
  );
}

export function SettingsView() {
  const settings = useApp((s) => s.settings)!;
  const capabilities = useApp((s) => s.capabilities);
  const appInfo = useApp((s) => s.appInfo);
  const shell = useApp((s) => s.shell);
  const pushToast = useApp((s) => s.pushToast);
  const setPreview = useApp((s) => s.setPreview);
  const saveSettings = useApp((s) => s.saveSettings);
  const refreshCapabilities = useApp((s) => s.refreshCapabilities);
  const refreshShell = useApp((s) => s.refreshShell);

  const [draft, setDraft] = useState<Settings>(() => structuredClone(settings));
  const [section, setSection] = useState<SectionId>("general");
  const [editor, setEditor] = useState<{ theme: Theme; isNew: boolean } | null>(null);
  const [checkingEngines, setCheckingEngines] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  // Reload the draft when the saved settings change (save, import, reset, shell registration).
  useEffect(() => {
    setDraft(structuredClone(settings));
  }, [settings]);

  // Live preview of appearance, layout and typography while editing (not yet saved).
  useEffect(() => {
    setPreview(draft);
  }, [draft, setPreview]);
  useEffect(() => {
    return () => setPreview(null);
  }, [setPreview]);

  const dirty = useMemo(() => !settingsEqual(draft, settings), [draft, settings]);

  const upd = <K extends keyof Settings>(key: K, patch: Partial<Settings[K]>) => {
    setDraft((d) => {
      const current = d[key] as unknown as Record<string, unknown>;
      const merged = { ...current, ...(patch as unknown as Record<string, unknown>) };
      return { ...d, [key]: merged } as Settings;
    });
  };

  const onSave = async () => {
    const ok = await saveSettings(draft);
    if (ok) {
      const fresh = useApp.getState().settings;
      if (fresh) setDraft(structuredClone(fresh));
    }
  };

  const discard = () => {
    setDraft(structuredClone(settings));
  };

  const resetAll = async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      window.setTimeout(() => setConfirmReset(false), 4000);
      return;
    }
    setConfirmReset(false);
    try {
      const fresh = await api.resetSettings();
      useApp.setState({ settings: fresh, previewSettings: null });
      setDraft(structuredClone(fresh));
      void refreshCapabilities();
      void refreshShell();
      pushToast("success", "All settings were reset to their defaults.");
    } catch (e) {
      pushToast("error", errorText(e));
    }
  };

  const exportSettings = async () => {
    if (dirty) {
      pushToast("warning", "Save your changes first, then export.");
      return;
    }
    try {
      const path = await save({
        title: "Export FilePool settings",
        defaultPath: "filepool-settings.json",
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path) return;
      await api.exportSettings(path);
      pushToast("success", "Settings exported.");
    } catch (e) {
      pushToast("error", errorText(e));
    }
  };

  const importSettings = async () => {
    try {
      const picked = await open({
        title: "Import FilePool settings",
        multiple: false,
        directory: false,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (typeof picked !== "string") return;
      const fresh = await api.importSettings(picked);
      useApp.setState({ settings: fresh, previewSettings: null });
      setDraft(structuredClone(fresh));
      void refreshCapabilities();
      void refreshShell();
      pushToast("success", "Settings imported. Invalid values were corrected.");
    } catch (e) {
      pushToast("error", errorText(e));
    }
  };

  // ---------------------------------------------------------------------------
  // Theme actions
  // ---------------------------------------------------------------------------
  const themes = allThemes(draft.custom_themes);
  const currentTheme = findTheme(draft);
  const customIds = draft.custom_themes.map((t) => t.id);
  const existingIds = themes.map((t) => t.id);

  const selectTheme = (id: string) => upd("appearance", { theme_id: id });

  const newTheme = () => {
    const id = uniqueThemeId("custom", existingIds);
    setEditor({ theme: { ...blankTheme(), id, name: "Custom theme" }, isNew: true });
  };

  const editTheme = () => {
    if (!customIds.includes(currentTheme.id)) return;
    setEditor({ theme: structuredClone(currentTheme), isNew: false });
  };

  const duplicateTheme = () => {
    const id = uniqueThemeId(`${currentTheme.id}-copy`, existingIds);
    const copy = sanitizeTheme({
      ...structuredClone(currentTheme),
      id,
      name: `${currentTheme.name} Copy`.slice(0, 48),
    });
    if (!copy) return;
    setEditor({ theme: copy, isNew: true });
  };

  const saveThemeFromEditor = (t: Theme) => {
    setDraft((d) => {
      const exists = d.custom_themes.some((x) => x.id === t.id);
      const custom_themes = exists ? d.custom_themes.map((x) => (x.id === t.id ? t : x)) : [...d.custom_themes, t];
      return { ...d, custom_themes, appearance: { ...d.appearance, theme_id: t.id } };
    });
    setEditor(null);
    pushToast("info", "Theme saved in the editor. Click Save changes to keep it.");
  };

  const deleteTheme = () => {
    if (!customIds.includes(currentTheme.id)) return;
    if (!window.confirm(`Delete the custom theme "${currentTheme.name}"?`)) return;
    const id = currentTheme.id;
    setDraft((d) => ({
      ...d,
      custom_themes: d.custom_themes.filter((x) => x.id !== id),
      appearance: { ...d.appearance, theme_id: d.appearance.theme_id === id ? "craft" : d.appearance.theme_id },
    }));
    pushToast("info", "Custom theme removed. Click Save changes to keep it.");
  };

  const exportTheme = async () => {
    try {
      const path = await save({
        title: "Export theme",
        defaultPath: `${currentTheme.id}.filepool-theme.json`,
        filters: [{ name: "FilePool theme", extensions: ["json"] }],
      });
      if (!path) return;
      await api.writeTextFile(path, JSON.stringify(currentTheme, null, 2));
      pushToast("success", `Theme "${currentTheme.name}" exported.`);
    } catch (e) {
      pushToast("error", errorText(e));
    }
  };

  const importTheme = async () => {
    try {
      const picked = await open({
        title: "Import theme file",
        multiple: false,
        directory: false,
        filters: [{ name: "FilePool theme", extensions: ["json"] }],
      });
      if (typeof picked !== "string") return;
      const text = await api.readTextFile(picked);
      const theme = themeFromText(text, existingIds);
      if (!theme) {
        pushToast("error", "This file is not a valid FilePool theme.");
        return;
      }
      setDraft((d) => ({
        ...d,
        custom_themes: [...d.custom_themes.filter((x) => x.id !== theme.id), theme],
        appearance: { ...d.appearance, theme_id: theme.id },
      }));
      pushToast("success", `Theme "${theme.name}" imported. Click Save changes to keep it.`);
    } catch (e) {
      pushToast("error", errorText(e));
    }
  };

  // ---------------------------------------------------------------------------
  // Engine / Windows / temp actions
  // ---------------------------------------------------------------------------
  const recheckEngines = async () => {
    setCheckingEngines(true);
    await refreshCapabilities();
    window.setTimeout(() => setCheckingEngines(false), 300);
    pushToast("info", "Engine detection refreshed with the saved engine paths.");
  };

  const registerShell = async () => {
    try {
      const status = await api.windowsShellRegister();
      const fresh = await api.getSettings();
      useApp.setState({ shell: status, settings: fresh });
      setDraft(structuredClone(fresh));
      pushToast("success", `Explorer menu registered (${status.verb_count} entries).`);
    } catch (e) {
      pushToast("error", errorText(e));
    }
  };

  const unregisterShell = async () => {
    try {
      const status = await api.windowsShellUnregister();
      const fresh = await api.getSettings();
      useApp.setState({ shell: status, settings: fresh });
      setDraft(structuredClone(fresh));
      pushToast("success", "Explorer menu entries removed.");
    } catch (e) {
      pushToast("error", errorText(e));
    }
  };

  const clearTemp = async () => {
    try {
      const freed = await api.clearTemp();
      pushToast("success", freed > 0 ? `Removed ${formatBytes(freed)} of temporary files.` : "The temporary folder is already empty.");
    } catch (e) {
      pushToast("error", errorText(e));
    }
  };

  const pickBg = async () => {
    try {
      const picked = await open({
        title: "Choose background image",
        multiple: false,
        directory: false,
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"] }],
      });
      if (typeof picked !== "string") return;
      // Verify the backend can read it before we store the path.
      await api.readImageDataUrl(picked);
      upd("appearance", { background_image: picked });
    } catch (e) {
      pushToast("error", `Cannot use this image: ${errorText(e)}`);
    }
  };

  const pickEngine = async (title: string, onPick: (path: string) => void) => {
    const picked = await open({ title, multiple: false, directory: false, filters: [{ name: "Programs", extensions: ["exe"] }] });
    if (typeof picked === "string") onPick(picked);
  };

  const toggleWindowVerb = (key: "convert" | "optimize" | "enhance" | "create_archive" | "extract_archive" | "open_with", value: boolean) => {
    setDraft((d) => ({ ...d, windows: { ...d.windows, [key]: value } }));
  };

  const moveNav = (index: number, dir: -1 | 1) => {
    const next = [...draft.layout.nav_order];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    upd("layout", { nav_order: next });
  };

  // ---------------------------------------------------------------------------
  // Sections
  // ---------------------------------------------------------------------------
  const c = draft.conversion;
  const comp = draft.compression;
  const enh = draft.enhancement;
  const arc = draft.archive;
  const eng = capabilities?.engines;

  const renderSection = () => {
    switch (section) {
      case "general":
        return (
          <div className="panel">
            <div className="panel-title">General</div>
            <Row name="Default workspace on start" hint="The workspace FilePool opens first.">
              <select
                className="select"
                value={draft.general.default_workspace}
                onChange={(e) => upd("general", { default_workspace: e.target.value as Settings["general"]["default_workspace"] })}
              >
                {WORKSPACES.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label}
                  </option>
                ))}
              </select>
            </Row>
            <Row name="Remember recent files" hint="Keep a local list of files you processed. Stored only on this computer.">
              <Toggle checked={draft.general.remember_recent} onChange={(v) => upd("general", { remember_recent: v })} />
            </Row>
            <Row name="Recent files limit" hint="How many recent files to keep (5–200).">
              <Num value={draft.general.recent_limit} min={5} max={200} onChange={(v) => upd("general", { recent_limit: v })} />
            </Row>
          </div>
        );

      case "appearance":
        return (
          <div className="panel">
            <div className="panel-title">Appearance</div>
            <Row name="Theme" hint="20 built-in themes with dark and light variants, plus your custom themes.">
              <select className="select" value={currentTheme.id} onChange={(e) => selectTheme(e.target.value)}>
                {themes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {customIds.includes(t.id) ? " (custom)" : ""}
                  </option>
                ))}
              </select>
              <button className="btn small" onClick={() => setSection("themes")}>
                Manage themes
              </button>
            </Row>
            <Row name="Theme variant">
              <select
                className="select"
                value={draft.appearance.theme_variant}
                onChange={(e) => upd("appearance", { theme_variant: e.target.value as "dark" | "light" })}
              >
                <option value="dark">Dark</option>
                <option value="light">Light</option>
              </select>
            </Row>
            <Row name="Density" hint="Space between rows and controls.">
              <select
                className="select"
                value={draft.appearance.density}
                onChange={(e) => upd("appearance", { density: e.target.value as Settings["appearance"]["density"] })}
              >
                <option value="compact">Compact</option>
                <option value="comfortable">Comfortable</option>
                <option value="spacious">Spacious</option>
              </select>
            </Row>
            <Row name="Icon size">
              <select
                className="select"
                value={draft.appearance.icon_size}
                onChange={(e) => upd("appearance", { icon_size: e.target.value as Settings["appearance"]["icon_size"] })}
              >
                <option value="small">Small</option>
                <option value="medium">Medium</option>
                <option value="large">Large</option>
              </select>
            </Row>
            <Row name="Corner style">
              <select
                className="select"
                value={draft.appearance.corner_style}
                onChange={(e) => upd("appearance", { corner_style: e.target.value as "rounded" | "square" })}
              >
                <option value="rounded">Rounded</option>
                <option value="square">Square</option>
              </select>
            </Row>
            <Row name="Corner radius" hint="Used when the corner style is rounded (0–20 px).">
              <Range
                value={draft.appearance.corner_radius}
                min={0}
                max={20}
                disabled={draft.appearance.corner_style === "square"}
                onChange={(v) => upd("appearance", { corner_radius: v })}
                format={(v) => `${v}px`}
              />
            </Row>
            <Row name="Border width" hint="0–4 px.">
              <Range value={draft.appearance.border_width} min={0} max={4} onChange={(v) => upd("appearance", { border_width: v })} format={(v) => `${v}px`} />
            </Row>
            <Row name="Shadow intensity" hint="0 = no shadows, 100 = strongest.">
              <Range
                value={draft.appearance.shadow_intensity}
                min={0}
                max={100}
                onChange={(v) => upd("appearance", { shadow_intensity: v })}
                format={(v) => `${v}%`}
              />
            </Row>
            <Row name="Animations" hint="Short transitions on buttons and panels.">
              <Toggle checked={draft.appearance.animations} onChange={(v) => upd("appearance", { animations: v })} />
            </Row>
            <Row name="Reduce motion" hint="Turns off all transitions and animations.">
              <Toggle checked={draft.appearance.reduced_motion} onChange={(v) => upd("appearance", { reduced_motion: v })} />
            </Row>
            <Row name="Background image" hint="A local image shown dimly behind the interface. PNG, JPG, WebP, GIF or BMP, max 16 MB.">
              <input
                className="input"
                style={{ width: 240 }}
                value={draft.appearance.background_image}
                placeholder="No background image"
                title={draft.appearance.background_image}
                onChange={(e) => upd("appearance", { background_image: e.target.value })}
              />
              <button className="btn small" onClick={() => void pickBg()}>
                <FolderOpen size={13} /> Choose…
              </button>
              {draft.appearance.background_image && (
                <button className="btn small ghost" onClick={() => upd("appearance", { background_image: "" })}>
                  Clear
                </button>
              )}
            </Row>
            <Row name="Background opacity" hint="How strong the background image shows (0–80%).">
              <Range
                value={draft.appearance.background_opacity}
                min={0}
                max={80}
                onChange={(v) => upd("appearance", { background_opacity: v })}
                format={(v) => `${v}%`}
              />
            </Row>
          </div>
        );

      case "themes":
        return (
          <div className="panel">
            <div className="panel-title">
              Themes
              <div className="spacer" />
              <button className="btn small" onClick={newTheme}>
                <Plus size={14} /> New theme
              </button>
              <button className="btn small" onClick={() => void importTheme()}>
                <Upload size={14} /> Import
              </button>
              <button className="btn small" onClick={() => void exportTheme()}>
                <Download size={14} /> Export
              </button>
            </div>
            <div className="panel-sub" style={{ marginBottom: 10 }}>
              20 built-in themes: Midnight, Paper, AMOLED, Graphite, Obsidian, Arctic, Nord, Dracula, Catppuccin, Tokyo
              Night, Solarized, Gruvbox, Monokai, Rosé Pine, Craft, Ocean, Forest, Sunset, Lavender and Mint. Each has a
              dark and a light palette. Previews below use the current variant ({draft.appearance.theme_variant}).
            </div>
            <div className="theme-grid">
              {themes.map((t) => {
                const p = draft.appearance.theme_variant === "light" ? t.light : t.dark;
                const active = t.id === draft.appearance.theme_id;
                return (
                  <button key={t.id} className={`theme-card${active ? " active" : ""}`} onClick={() => selectTheme(t.id)} title={t.name}>
                    <div className="theme-preview">
                      <div className="tp-side" style={{ background: p.sidebar }}>
                        <div className="tp-line" style={{ background: p.accent, width: "70%" }} />
                        <div className="tp-line" style={{ background: p.text_secondary, width: "85%" }} />
                        <div className="tp-line" style={{ background: p.text_secondary, width: "60%" }} />
                      </div>
                      <div className="tp-main" style={{ background: p.panel }}>
                        <div className="tp-line" style={{ background: p.text, width: "55%" }} />
                        <div className="tp-line" style={{ background: p.text_secondary, width: "85%" }} />
                        <div className="row" style={{ gap: 3, marginTop: "auto" }}>
                          <span style={{ width: 22, height: 10, borderRadius: 3, background: p.accent, display: "inline-block" }} />
                          <span style={{ width: 22, height: 10, borderRadius: 3, background: p.button, display: "inline-block" }} />
                          <span style={{ width: 10, height: 10, borderRadius: 5, background: p.success, display: "inline-block" }} />
                          <span style={{ width: 10, height: 10, borderRadius: 5, background: p.warning, display: "inline-block" }} />
                          <span style={{ width: 10, height: 10, borderRadius: 5, background: p.error, display: "inline-block" }} />
                        </div>
                      </div>
                    </div>
                    <div className="tc-name">
                      <span className="ellipsis">{t.name}</span>
                      {customIds.includes(t.id) && <span className="badge">Custom</span>}
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <span className="panel-sub">
                Selected: <b>{currentTheme.name}</b>
                {customIds.includes(currentTheme.id) ? " (custom theme)" : " (built-in theme)"}
              </span>
              <div className="spacer" style={{ flex: 1 }} />
              {customIds.includes(currentTheme.id) && (
                <>
                  <button className="btn small" onClick={editTheme}>
                    <Pencil size={13} /> Edit colors
                  </button>
                  <button className="btn small danger" onClick={deleteTheme}>
                    <Trash2 size={13} /> Delete
                  </button>
                </>
              )}
              <button className="btn small" onClick={duplicateTheme}>
                <Copy size={13} /> Duplicate as custom
              </button>
            </div>
            <div className="panel-sub" style={{ marginTop: 8 }}>
              Custom themes can be edited with a color picker and hex values, with live preview, and contain both a dark
              and a light palette. Changes stay in memory until you click Save changes at the top.
            </div>
          </div>
        );

      case "layout":
        return (
          <div className="panel">
            <div className="panel-title">Layout</div>
            <Row name="Collapse sidebar" hint="Show icons only.">
              <Toggle checked={draft.layout.sidebar_collapsed} onChange={(v) => upd("layout", { sidebar_collapsed: v })} />
            </Row>
            <Row name="Hide sidebar" hint="The top bar gets a menu button to show it again.">
              <Toggle checked={draft.layout.sidebar_hidden} onChange={(v) => upd("layout", { sidebar_hidden: v })} />
            </Row>
            <Row name="Sidebar width" hint="160–360 px. Not used while collapsed.">
              <Range
                value={draft.layout.sidebar_width}
                min={160}
                max={360}
                disabled={draft.layout.sidebar_collapsed}
                onChange={(v) => upd("layout", { sidebar_width: v })}
                format={(v) => `${v}px`}
              />
            </Row>
            <Row name="Show preview panel" hint="Reserved space for previews in workspaces.">
              <Toggle checked={draft.layout.show_preview_panel} onChange={(v) => upd("layout", { show_preview_panel: v })} />
            </Row>
            <div className="field-row" style={{ alignItems: "flex-start" }}>
              <div className="info">
                <span className="name">Navigation order</span>
                <span className="hint">Change the order of the 8 workspaces in the sidebar.</span>
              </div>
              <div className="col" style={{ minWidth: 260 }}>
                {draft.layout.nav_order.map((id, i) => (
                  <div key={id} className="row" style={{ flexWrap: "nowrap", justifyContent: "space-between" }}>
                    <span className="small">{WORKSPACES.find((w) => w.id === id)?.label ?? id}</span>
                    <span className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
                      <button className="icon-btn" title="Move up" disabled={i === 0} onClick={() => moveNav(i, -1)}>
                        <ArrowUp size={14} />
                      </button>
                      <button className="icon-btn" title="Move down" disabled={i === draft.layout.nav_order.length - 1} onClick={() => moveNav(i, 1)}>
                        <ArrowDown size={14} />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );

      case "typography":
        return (
          <div className="panel">
            <div className="panel-title">Typography</div>
            <datalist id="filepool-fonts">
              <option value="Segoe UI" />
              <option value="Arial" />
              <option value="Calibri" />
              <option value="Verdana" />
              <option value="Tahoma" />
              <option value="Georgia" />
              <option value="Consolas" />
              <option value="Cascadia Mono" />
              <option value="Courier New" />
            </datalist>
            <Row name="Font family" hint="Any font name installed on Windows.">
              <input
                className="input"
                list="filepool-fonts"
                style={{ width: 210 }}
                value={draft.typography.font_family}
                onChange={(e) => upd("typography", { font_family: e.target.value })}
              />
            </Row>
            <Row name="Font size" hint="11–22 px.">
              <Range value={draft.typography.font_size} min={11} max={22} onChange={(v) => upd("typography", { font_size: v })} format={(v) => `${v}px`} />
            </Row>
            <Row name="Font weight">
              <select className="select" value={draft.typography.font_weight} onChange={(e) => upd("typography", { font_weight: Number(e.target.value) })}>
                <option value={300}>Light (300)</option>
                <option value={400}>Regular (400)</option>
                <option value={500}>Medium (500)</option>
                <option value={600}>Semibold (600)</option>
                <option value={700}>Bold (700)</option>
                <option value={800}>Extra bold (800)</option>
              </select>
            </Row>
            <Row name="Interface scale" hint="Zooms the whole interface (75–150%).">
              <Range value={draft.typography.ui_scale} min={75} max={150} onChange={(v) => upd("typography", { ui_scale: v })} format={(v) => `${v}%`} />
            </Row>
            <Row name="Monospace font family" hint="Used for paths, hex values and code.">
              <input
                className="input"
                list="filepool-fonts"
                style={{ width: 210 }}
                value={draft.typography.mono_font_family}
                onChange={(e) => upd("typography", { mono_font_family: e.target.value })}
              />
            </Row>
            <Row name="Monospace font size" hint="10–20 px.">
              <Range
                value={draft.typography.mono_font_size}
                min={10}
                max={20}
                onChange={(v) => upd("typography", { mono_font_size: v })}
                format={(v) => `${v}px`}
              />
            </Row>
          </div>
        );

      case "files":
        return (
          <div className="panel">
            <div className="panel-title">File Handling</div>
            <Row name="Default output folder" hint="Empty = next to the original file. Workspaces can still pick another folder.">
              <input
                className="input"
                style={{ width: 250 }}
                value={draft.file_handling.default_output_dir}
                placeholder="Same folder as the original"
                onChange={(e) => upd("file_handling", { default_output_dir: e.target.value })}
              />
              <button
                className="btn small"
                onClick={async () => {
                  const dir = await pickFolder("Choose default output folder");
                  if (dir) upd("file_handling", { default_output_dir: dir });
                }}
              >
                <FolderOpen size={13} /> Browse
              </button>
            </Row>
            <Row
              name="Overwrite existing output files"
              hint="Off by default. Originals are never overwritten, even when this is on: a file is only replaced when it is not the input file."
            >
              <Toggle checked={draft.file_handling.overwrite_existing} onChange={(v) => upd("file_handling", { overwrite_existing: v })} />
            </Row>
          </div>
        );

      case "conversion":
        return (
          <div className="panel">
            <div className="panel-title">Conversion</div>
            <Row name="Image quality" hint="Quality used when converting to JPG (1–100).">
              <Range value={c.image_quality} min={1} max={100} onChange={(v) => upd("conversion", { image_quality: v })} />
            </Row>
            <Row name="Audio bitrate (kbps)" hint="32–320 kbps for lossy audio targets.">
              <Num value={c.audio_bitrate_kbps} min={32} max={320} onChange={(v) => upd("conversion", { audio_bitrate_kbps: v })} />
            </Row>
            <Row name="Video CRF" hint="0–51. Lower = better quality and larger file. 23 is a good default.">
              <Range value={c.video_crf} min={0} max={51} onChange={(v) => upd("conversion", { video_crf: v })} />
            </Row>
            <Row name="Preferred image format" hint="Pre-selected in File Converter for image files.">
              <select className="select" value={c.image_format} onChange={(e) => upd("conversion", { image_format: e.target.value })}>
                {["png", "jpg", "bmp", "tiff", "gif", "ico"].map((f) => (
                  <option key={f} value={f}>
                    {f.toUpperCase()}
                  </option>
                ))}
              </select>
            </Row>
            <Row name="Preferred audio format">
              <select className="select" value={c.audio_format} onChange={(e) => upd("conversion", { audio_format: e.target.value })}>
                {["mp3", "wav", "flac", "ogg", "aac", "m4a"].map((f) => (
                  <option key={f} value={f}>
                    {f.toUpperCase()}
                  </option>
                ))}
              </select>
            </Row>
            <Row name="Preferred video format">
              <select className="select" value={c.video_format} onChange={(e) => upd("conversion", { video_format: e.target.value })}>
                {["mp4", "mkv", "mov", "avi", "webm"].map((f) => (
                  <option key={f} value={f}>
                    {f.toUpperCase()}
                  </option>
                ))}
              </select>
            </Row>
            <Row name="Preferred document format">
              <select className="select" value={c.document_format} onChange={(e) => upd("conversion", { document_format: e.target.value })}>
                {["pdf", "txt", "html", "rtf", "docx", "odt", "xlsx", "csv"].map((f) => (
                  <option key={f} value={f}>
                    {f.toUpperCase()}
                  </option>
                ))}
              </select>
            </Row>
            <div className="panel-sub">
              Targets are shown only when the engine is available: audio and video need FFmpeg, Office/e-book
              conversions need LibreOffice. Built-in PDF, text, spreadsheet, image and archive tools always work.
            </div>
          </div>
        );

      case "compression":
        return (
          <div className="panel">
            <div className="panel-title">Compression</div>
            <Row name="Default preset" hint="Used as the starting point in File Optimizer.">
              <select className="select" value={comp.preset} onChange={(e) => upd("compression", { preset: e.target.value })}>
                <option value="max_quality">Max quality</option>
                <option value="balanced">Balanced</option>
                <option value="max_compression">Max compression</option>
                <option value="custom">Custom (use the values below)</option>
              </select>
            </Row>
            <Row name="Image quality" hint="1–100. Lower gives smaller images.">
              <Range value={comp.image_quality} min={1} max={100} onChange={(v) => upd("compression", { image_quality: v })} />
            </Row>
            <Row name="Audio bitrate (kbps)" hint="32–320 kbps for lossy audio.">
              <Num value={comp.audio_bitrate_kbps} min={32} max={320} onChange={(v) => upd("compression", { audio_bitrate_kbps: v })} />
            </Row>
            <Row name="Video CRF" hint="Higher = smaller file, lower quality (0–51).">
              <Range value={comp.video_crf} min={0} max={51} onChange={(v) => upd("compression", { video_crf: v })} />
            </Row>
            <Row name="Remove PDF metadata" hint="Removes author, title, producer and XMP metadata and re-compresses PDF streams.">
              <Toggle checked={comp.pdf_remove_metadata} onChange={(v) => upd("compression", { pdf_remove_metadata: v })} />
            </Row>
            <div className="panel-sub">
              If optimization cannot make a file smaller, the task fails with the exact before/after numbers and no output
              file is kept. WAV and FLAC are not re-encoded.
            </div>
          </div>
        );

      case "enhancement":
        return (
          <div className="panel">
            <div className="panel-title">Enhancement</div>
            <Row name="Default mode" hint="Quality = real upscale/re-encode. Size target = add real data to reach a size. Padding = clearly labelled artificial padding.">
              <select className="select" value={enh.mode} onChange={(e) => upd("enhancement", { mode: e.target.value })}>
                <option value="quality">Quality</option>
                <option value="size">Size target</option>
                <option value="padding">Padding (artificial)</option>
              </select>
            </Row>
            <Row name="Image scale (%)" hint="100–800%. Used in Quality mode.">
              <Num value={enh.scale_percent} min={100} max={800} onChange={(v) => upd("enhancement", { scale_percent: v })} />
            </Row>
            <Row name="Resampling filter" hint="Used for image upscaling.">
              <select className="select" value={enh.filter} onChange={(e) => upd("enhancement", { filter: e.target.value })}>
                <option value="lanczos">Lanczos</option>
                <option value="bicubic">Bicubic</option>
                <option value="bilinear">Bilinear</option>
                <option value="nearest">Nearest neighbor</option>
              </select>
            </Row>
            <Row name="Image quality" hint="60–100 for enhanced images.">
              <Range value={enh.image_quality} min={60} max={100} onChange={(v) => upd("enhancement", { image_quality: v })} />
            </Row>
            <Row name="Target size (MB)" hint="Default for Size target and Padding modes.">
              <Num value={enh.target_size_mb} min={0.001} step={0.1} onChange={(v) => upd("enhancement", { target_size_mb: v })} />
            </Row>
            <Row name="Audio bitrate (kbps)" hint="32–512 kbps for re-encoded audio.">
              <Num value={enh.audio_bitrate_kbps} min={32} max={512} onChange={(v) => upd("enhancement", { audio_bitrate_kbps: v })} />
            </Row>
            <Row name="Video CRF" hint="0–51. Low values (18) give a high-quality re-encode.">
              <Range value={enh.video_crf} min={0} max={51} onChange={(v) => upd("enhancement", { video_crf: v })} />
            </Row>
            <div className="panel-sub">
              Enhancement never uses AI and never claims to restore lost details. Padding data starts with the marker
              FILEPOOL-ARTIFICIAL-PADDING-BEGIN so anyone can see it is artificial.
            </div>
          </div>
        );

      case "archive":
        return (
          <div className="panel">
            <div className="panel-title">Archive Management</div>
            <Row name="Default format" hint="Used when creating archives. RAR creation is not supported.">
              <select className="select" value={arc.default_format} onChange={(e) => upd("archive", { default_format: e.target.value })}>
                {(capabilities?.archive_create_formats ?? ["zip"]).map((f) => (
                  <option key={f} value={f}>
                    .{f}
                  </option>
                ))}
              </select>
            </Row>
            <Row name="Default compression level" hint="0 = store only, 9 = smallest file.">
              <Range value={arc.compression_level} min={0} max={9} onChange={(v) => upd("archive", { compression_level: v })} />
            </Row>
            <Row name="Extraction location" hint="Sub-folder named after the archive, or directly in the output folder.">
              <select className="select" value={arc.extract_mode} onChange={(e) => upd("archive", { extract_mode: e.target.value })}>
                <option value="subfolder">New sub-folder per archive</option>
                <option value="here">Directly in the output folder</option>
              </select>
            </Row>
            <Row name="Overwrite files on extraction" hint="Off = existing files are kept and the new file gets a number like ' (1)'. On = existing files are replaced.">
              <Toggle checked={arc.overwrite} onChange={(v) => upd("archive", { overwrite: v })} />
            </Row>
            <Row name="Maximum entries" hint="Rejects archives with more entries than this. Default 100,000.">
              <Num value={arc.max_entries} min={1} step={1000} width={130} onChange={(v) => upd("archive", { max_entries: v })} />
            </Row>
            <Row name="Maximum total size (MB)" hint="Maximum unpacked size. Default 20,480 MB (20 GB).">
              <Num value={arc.max_total_mb} min={1} step={100} width={130} onChange={(v) => upd("archive", { max_total_mb: v })} />
            </Row>
            <Row name="Maximum compression ratio" hint="Archives larger than 64 MB unpacked that exceed this ratio are rejected as possible decompression bombs. Default 1000.">
              <Num value={arc.max_ratio} min={1} step={10} width={130} onChange={(v) => upd("archive", { max_ratio: v })} />
            </Row>
            <Row name="Maximum folder depth" hint="Entries nested deeper than this are rejected. Default 32.">
              <Num value={arc.max_depth} min={1} max={256} width={110} onChange={(v) => upd("archive", { max_depth: v })} />
            </Row>
            <div className="row" style={{ marginTop: 8 }}>
              <button
                className="btn small ghost"
                onClick={() =>
                  upd("archive", {
                    max_entries: 100000,
                    max_total_mb: 20480,
                    max_ratio: 1000,
                    max_depth: 32,
                  })
                }
              >
                <RotateCcw size={13} /> Reset safety limits
              </button>
            </div>
            <div className="panel-sub" style={{ marginTop: 8 }}>
              Always blocked, regardless of these limits: paths with "..", absolute paths, drive letters and UNC paths,
              Windows device names (CON, NUL, COM1 ...), alternate data streams, symbolic links and hard links.
            </div>
          </div>
        );

      case "engine":
        return (
          <div className="panel">
            <div className="panel-title">Processing Engine</div>
            <Row name="CPU mode" hint="Auto = half of the cores, up to 4 tasks (never all cores). Low = 1. Balanced = half of the cores, 2–6. Max = every core. Custom = your number.">
              <select className="select" value={draft.processing.cpu_mode} onChange={(e) => upd("processing", { cpu_mode: e.target.value })}>
                <option value="auto">Automatic</option>
                <option value="low">Low (1 task)</option>
                <option value="balanced">Balanced</option>
                <option value="max">Maximum</option>
                <option value="custom">Custom threads</option>
              </select>
            </Row>
            <Row name="Custom threads" hint="1–128 parallel tasks. Only used with the Custom CPU mode.">
              <Num value={draft.processing.custom_threads} min={1} max={128} disabled={draft.processing.cpu_mode !== "custom"} onChange={(v) => upd("processing", { custom_threads: v })} />
            </Row>
            <Row name="Keep processing history" hint="Stores finished tasks locally (no passwords, no file contents).">
              <Toggle checked={draft.processing.keep_history} onChange={(v) => upd("processing", { keep_history: v })} />
            </Row>
            <Row name="History limit" hint="10–5000 entries.">
              <Num value={draft.processing.history_limit} min={10} max={5000} width={110} onChange={(v) => upd("processing", { history_limit: v })} />
            </Row>
            <Row name="FFmpeg path" hint="FFmpeg and FFprobe are not included. Install FFmpeg, or set a custom ffmpeg.exe or FILEPOOL_FFMPEG. Empty = auto-detect from PATH or a tools folder next to the app.">
              <input
                className="input"
                style={{ width: 250 }}
                value={draft.engines.ffmpeg_path}
                placeholder="Auto-detect ffmpeg.exe"
                onChange={(e) => upd("engines", { ffmpeg_path: e.target.value })}
              />
              <button className="btn small" onClick={() => void pickEngine("Choose ffmpeg.exe", (p) => upd("engines", { ffmpeg_path: p }))}>
                <FolderOpen size={13} /> Browse
              </button>
            </Row>
            <Row name="LibreOffice path" hint="Optional. LibreOffice is not bundled. It is needed for Word, PowerPoint, Excel and OpenDocument conversions. Empty = search Program Files, PATH and FILEPOOL_SOFFICE.">
              <input
                className="input"
                style={{ width: 250 }}
                value={draft.engines.soffice_path}
                placeholder="Auto-detect soffice.exe"
                onChange={(e) => upd("engines", { soffice_path: e.target.value })}
              />
              <button className="btn small" onClick={() => void pickEngine("Choose soffice.exe", (p) => upd("engines", { soffice_path: p }))}>
                <FolderOpen size={13} /> Browse
              </button>
            </Row>
            <Row name="7-Zip path" hint="7-Zip is not included. Install it, or set a custom 7z.exe or FILEPOOL_7Z. Empty = auto-detect from PATH or a tools folder next to the app. RAR extraction also works with the built-in reader.">
              <input
                className="input"
                style={{ width: 250 }}
                value={draft.engines.sevenzip_path}
                placeholder="Auto-detect 7z.exe"
                onChange={(e) => upd("engines", { sevenzip_path: e.target.value })}
              />
              <button className="btn small" onClick={() => void pickEngine("Choose 7z.exe", (p) => upd("engines", { sevenzip_path: p }))}>
                <FolderOpen size={13} /> Browse
              </button>
            </Row>
            <div className="field-row" style={{ alignItems: "flex-start" }}>
              <div className="info">
                <span className="name">Dependency status</span>
                <span className="hint">FFmpeg, FFprobe and 7-Zip come with FilePool. LibreOffice is optional and must be installed by you. Tools start only for a task that needs them.</span>
                <button className="btn small" style={{ marginTop: 6, alignSelf: "flex-start" }} disabled={checkingEngines} onClick={() => void recheckEngines()}>
                  <RefreshCw size={13} /> Recheck engines (uses saved paths)
                </button>
              </div>
              <div className="col" style={{ gap: 8, minWidth: 360, maxWidth: 520 }}>
                {(eng?.dependencies ?? []).map((dep) => (
                  <div key={dep.id} className="dep-card">
                    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                      <b>{dep.name}</b>
                      {dep.found && dep.functional ? <span className="badge ok">Ready</span> : dep.found ? <span className="badge warn">Found, not usable</span> : <span className="badge err">Missing</span>}
                      {dep.source && <span className="badge">{dep.source === "bundled" ? "App tools folder" : dep.source === "configured" ? "From Settings" : dep.source === "environment" ? "Environment variable" : dep.source === "path" ? "System PATH" : dep.source === "system" ? "Installed" : dep.source}</span>}
                    </div>
                    {dep.version && <div className="tiny muted ellipsis" title={dep.version}>{dep.version}</div>}
                    {dep.path && <div className="tiny muted mono ellipsis" title={dep.path}>{dep.path}</div>}
                    <div className="tiny muted">{dep.version || dep.path ? dep.needed_for : dep.detail}</div>
                    {!dep.found && (
                      <div className="dep-missing">
                        <div className="tiny">{dep.install_hint}</div>
                        <button className="btn small" onClick={() => void api.openUrl(dep.download_url).catch((e) => pushToast("error", errorText(e)))}>
                          <Download size={13} /> Open download page
                        </button>
                        <span className="tiny muted mono ellipsis" title={dep.download_url}>{dep.download_url}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
            <div className="panel-sub">
              Engine path changes apply after you click Save changes (detection is refreshed automatically). When a dependency is
              missing, its formats are hidden and tasks that need it fail with a message that says what to install.
            </div>
          </div>
        );

      case "windows":
        return (
          <div className="panel">
            <div className="panel-title">Windows Integration</div>
            <div className="row" style={{ marginBottom: 8 }}>
              {shell.installed ? (
                <span className="badge ok">
                  <ShieldCheck size={12} /> Explorer menu installed ({shell.verb_count} entries)
                </span>
              ) : (
                <span className="badge warn">Explorer menu not installed</span>
              )}
              <div className="spacer" style={{ flex: 1 }} />
              <button className="btn small" onClick={() => void registerShell()}>
                <Plus size={13} /> Register now
              </button>
              <button className="btn small danger" onClick={() => void unregisterShell()}>
                <Trash2 size={13} /> Remove all entries
              </button>
            </div>
            <Row name="Enable Explorer context menu" hint="Adds FilePool actions to the right-click menu of files and folders. Stored only for your Windows user (HKCU). The uninstaller removes them.">
              <Toggle checked={draft.windows.enabled} onChange={(v) => setDraft((d) => ({ ...d, windows: { ...d.windows, enabled: v } }))} />
            </Row>
            <Row name="Convert with FilePool" hint="Images, audio, video, PDF, documents, spreadsheets, slides and e-books (by type).">
              <Toggle checked={draft.windows.convert} onChange={(v) => toggleWindowVerb("convert", v)} />
            </Row>
            <Row name="Compress / Optimize with FilePool" hint="Images, PDF, audio and video files.">
              <Toggle checked={draft.windows.optimize} onChange={(v) => toggleWindowVerb("optimize", v)} />
            </Row>
            <Row name="Enhance / Expand with FilePool" hint="Images, audio and video files.">
              <Toggle checked={draft.windows.enhance} onChange={(v) => toggleWindowVerb("enhance", v)} />
            </Row>
            <Row name="Add to FilePool archive" hint="Folders (and the folder background menu).">
              <Toggle checked={draft.windows.create_archive} onChange={(v) => toggleWindowVerb("create_archive", v)} />
            </Row>
            <Row name="Extract with FilePool" hint="Archive files: ZIP, 7Z, RAR, TAR, GZ, BZ2, XZ.">
              <Toggle checked={draft.windows.extract_archive} onChange={(v) => toggleWindowVerb("extract_archive", v)} />
            </Row>
            <Row name="Open with FilePool" hint="Generic entry on every file and folder.">
              <Toggle checked={draft.windows.open_with} onChange={(v) => toggleWindowVerb("open_with", v)} />
            </Row>
            <div className="panel-sub">
              Per-type entries use SystemFileAssociations and ask Explorer for multi-selection support. The command line
              accepts several file paths. Use "Register now" or Save changes to write the menu entries. Entries point to the
              current FilePool.exe location (important for the portable build).
            </div>
          </div>
        );

      case "privacy":
        return (
          <div className="panel">
            <div className="panel-title">Privacy & Security</div>
            <div className="banner info" style={{ marginBottom: 8 }}>
              <ShieldCheck size={16} color="var(--accent)" />
              <div>
                FilePool works fully offline. It has no cloud features, no accounts, no telemetry, no analytics, no ads and
                no background service. It does not download anything at runtime. Archive and conversion passwords are
                passed directly to the engines and are never stored in settings, history, logs or command lines of other
                tools.
              </div>
            </div>
            <Row name="Clean temporary files at start" hint="Empties the FilePool temporary folder when the app opens.">
              <Toggle checked={draft.privacy.cleanup_temp_on_start} onChange={(v) => upd("privacy", { cleanup_temp_on_start: v })} />
            </Row>
            <Row name="Clean temporary files after each task" hint="Removes engine scratch files (for example LibreOffice profiles) when a task finishes.">
              <Toggle checked={draft.privacy.clear_temp_after_task} onChange={(v) => upd("privacy", { clear_temp_after_task: v })} />
            </Row>
            <div className="row" style={{ marginTop: 8 }}>
              <button className="btn small" onClick={() => void clearTemp()}>
                <Trash2 size={13} /> Clear temporary files now
              </button>
              <span className="panel-sub">Only files inside the FilePool temporary folder are removed.</span>
            </div>
          </div>
        );

      case "storage":
        return (
          <div className="panel">
            <div className="panel-title">Storage & Temporary Files</div>
            <Row name="Temporary folder" hint="Empty = use the FilePool data folder (temp sub-folder). Used for LibreOffice profiles and scratch files.">
              <input
                className="input"
                style={{ width: 250 }}
                value={draft.storage.temp_dir}
                placeholder="Default (data folder)"
                onChange={(e) => upd("storage", { temp_dir: e.target.value })}
              />
              <button
                className="btn small"
                onClick={async () => {
                  const dir = await pickFolder("Choose temporary folder");
                  if (dir) upd("storage", { temp_dir: dir });
                }}
              >
                <FolderOpen size={13} /> Browse
              </button>
            </Row>
            <Row name="Data folder" hint={appInfo?.portable ? "Portable mode: data is stored in the 'data' folder next to FilePool.exe." : "Portable mode is used when a file named portable.txt is next to FilePool.exe."}>
              <span className="mono small ellipsis" style={{ maxWidth: 330 }} title={appInfo?.app_dir}>
                {appInfo?.app_dir ?? "—"}
              </span>
              <button className="btn small" onClick={() => appInfo && void api.openInExplorer(appInfo.app_dir, false).catch((e) => pushToast("error", errorText(e)))}>
                <FolderOpen size={13} /> Open
              </button>
            </Row>
            <Row name="Settings file">
              <span className="mono small ellipsis" style={{ maxWidth: 330 }} title={appInfo?.config_path}>
                {appInfo?.config_path ?? "—"}
              </span>
            </Row>
            <Row name="History file">
              <span className="mono small ellipsis" style={{ maxWidth: 330 }} title={appInfo?.history_path}>
                {appInfo?.history_path ?? "—"}
              </span>
            </Row>
            <Row name="Recent files file">
              <span className="mono small ellipsis" style={{ maxWidth: 330 }} title={appInfo?.recent_path}>
                {appInfo?.recent_path ?? "—"}
              </span>
            </Row>
            <Row name="Current temporary folder">
              <span className="mono small ellipsis" style={{ maxWidth: 330 }} title={appInfo?.temp_dir}>
                {appInfo?.temp_dir ?? "—"}
              </span>
            </Row>
            <div className="panel-sub">
              Settings are written atomically to settings.json. A corrupt settings file is copied to settings.corrupt.json
              and defaults are used. Temporary engine paths apply after you save.
            </div>
          </div>
        );

      case "about":
        return (
          <div className="panel">
            <div className="panel-title">
              <Info size={15} /> About FilePool
            </div>
            <div className="col" style={{ gap: 6 }}>
              <div style={{ fontSize: 17, fontWeight: 700 }}>FilePool {appInfo?.version ?? "0.1.0"}</div>
              <div className="panel-sub" style={{ maxWidth: 700 }}>
                A lightweight, fully offline Windows file utility: convert, optimize, enhance/expand and archive files.
                Built with Tauri 2, React, TypeScript and Rust. The user interface runs in the Windows WebView2 runtime and
                talks only to the local Rust backend. There is no separate web server and no Electron.
              </div>
              <div className="row" style={{ marginTop: 4 }}>
                <span className="badge ok">Offline</span>
                <span className="badge">No telemetry</span>
                <span className="badge">No accounts</span>
                <span className="badge">HKCU only</span>
                {appInfo?.portable && <span className="badge">Portable</span>}
              </div>
            </div>
            <div className="field-row" style={{ marginTop: 10 }}>
              <div className="info">
                <span className="name">Built-in engines (no external tools)</span>
                <span className="hint">
                  Images (PNG, JPG, WebP decode, BMP, GIF, TIFF, ICO), PDF (text, text to PDF, metadata removal and stream
                  compression), text/HTML/RTF, spreadsheets (CSV, XLSX, XLS, ODS read; CSV/XLSX write), archives (ZIP with
                  AES-256, 7z with AES-256, RAR extract, TAR, GZ, BZ2, XZ).
                </span>
              </div>
            </div>
            <div className="field-row">
              <div className="info">
                <span className="name">Optional external engines</span>
                <span className="hint">
                  FFmpeg and FFprobe (audio and video convert, optimize, enhance, size target), 7-Zip (RAR extraction)
                  and LibreOffice (DOCX, DOC, ODT, PPTX, PPT, ODP, XLSX, XLS, ODS conversions) are not included.
                  FilePool finds them in a tools folder next to the app, PATH, standard install folders, the Windows
                  registry, or the explicit paths in Settings → Processing Engine.
                </span>
              </div>
            </div>
            <div className="field-row">
              <div className="info">
                <span className="name">Known limits</span>
                <span className="hint">
                  RAR creation is not supported (extraction only). WebP writing is not supported (reading works). Image
                  enhancement is real resampling, not AI upscaling. PDF optimization does not downsample images inside
                  PDFs. Padding mode adds labelled artificial bytes, not quality.
                </span>
              </div>
            </div>
            <div className="field-row">
              <div className="info">
                <span className="name">Data folder</span>
                <span className="hint mono">{appInfo?.app_dir ?? "—"}</span>
              </div>
              <button className="btn small" onClick={exportSettings}>
                <Download size={13} /> Export settings
              </button>
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="page">
      <div className="settings-actions">
        <button className="btn primary" disabled={!dirty} onClick={() => void onSave()}>
          <Save size={15} /> Save changes
        </button>
        <button className="btn" disabled={!dirty} onClick={discard}>
          <RotateCcw size={15} /> Discard
        </button>
        <span className="small muted">{dirty ? "You have unsaved changes. Appearance is previewed live." : "All changes are saved."}</span>
        <div className="spacer" style={{ flex: 1 }} />
        <button className="btn small" onClick={() => void exportSettings()}>
          <Download size={13} /> Export
        </button>
        <button className="btn small" onClick={() => void importSettings()}>
          <Upload size={13} /> Import
        </button>
        <button className={`btn small danger${confirmReset ? " active" : ""}`} onClick={() => void resetAll()}>
          <Trash2 size={13} /> {confirmReset ? "Click again to reset all" : "Reset all"}
        </button>
      </div>

      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {SECTIONS.map((s) => (
            <button key={s.id} className={section === s.id ? "active" : ""} onClick={() => setSection(s.id)}>
              {s.label}
            </button>
          ))}
        </nav>
        <div className="col" style={{ gap: 12 }}>
          {renderSection()}
        </div>
      </div>

      {editor && (
        <ThemeEditor
          initial={editor.theme}
          isNew={editor.isNew}
          existingIds={existingIds}
          onSave={saveThemeFromEditor}
          onCancel={() => setEditor(null)}
        />
      )}
    </div>
  );
}
