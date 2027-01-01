// Settings dialog over the window: 14 kept sections, live preview, save or cancel. No sidebar-only settings.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Copy,
  Download,
  FolderOpen,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { Settings, Theme } from "../api/types";
import { api, errorText } from "../api/client";
import { useApp } from "../store";
import { allThemes, blankTheme, findTheme, paletteFor, sanitizeTheme, themeFromText, uniqueThemeId } from "../themes";
import { formatBytes, settingsEqual } from "../utils";
import { Notice } from "./common";
import { ConfirmDialog, Modal, ThemeEditorDialog, ThemeSwatch } from "./dialogs";
import { pickFile, pickFolder, pickSavePath } from "./pickers";

const SECTIONS = [
  { id: "general", label: "General" },
  { id: "appearance", label: "Appearance" },
  { id: "themes", label: "Themes" },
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
    <div className="fp-field-row">
      <div className="fp-field-info">
        <span className="fp-row-label">{name}</span>
        {hint && <span className="fp-help">{hint}</span>}
      </div>
      <div className="fp-field-control">{children}</div>
    </div>
  );
}

function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <label className="fp-check-row">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <span>{checked ? "On" : "Off"}</span>
    </label>
  );
}

function Num({
  value,
  onChange,
  min,
  max,
  step,
  width,
  disabled,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  width?: number;
  disabled?: boolean;
  label: string;
}) {
  return (
    <input
      className="fp-input fp-input-num"
      style={{ width: width ?? 110 }}
      type="number"
      min={min}
      max={max}
      step={step ?? 1}
      disabled={disabled}
      aria-label={label}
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
  label,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  disabled?: boolean;
  label: string;
}) {
  return (
    <div className="fp-range-wrap">
      <input type="range" min={min} max={max} value={value} disabled={disabled} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="fp-range-value">{format ? format(value) : value}</span>
    </div>
  );
}

export function SettingsDialog() {
  const settings = useApp((s) => s.settings);
  const capabilities = useApp((s) => s.capabilities);
  const appInfo = useApp((s) => s.appInfo);
  const shell = useApp((s) => s.shell);
  const section = useApp((s) => s.settingsSection) as SectionId;
  const openSettings = useApp((s) => s.openSettings);
  const closeSettings = useApp((s) => s.closeSettings);
  const setPreview = useApp((s) => s.setPreview);
  const saveSettings = useApp((s) => s.saveSettings);
  const refreshCapabilities = useApp((s) => s.refreshCapabilities);
  const refreshShell = useApp((s) => s.refreshShell);

  const [draft, setDraft] = useState<Settings>(() => structuredClone(settings!));
  const [note, setNote] = useState<{ kind: "success" | "error" | "info"; text: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ theme: Theme; isNew: boolean } | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<{ title: string; text: string; label: string; danger?: boolean; run: () => Promise<void> } | null>(null);

  const dirty = useMemo(() => (settings ? !settingsEqual(draft, settings) : false), [draft, settings]);

  // Live preview while editing; cancel removes it.
  useEffect(() => {
    setPreview(draft);
  }, [draft, setPreview]);

  if (!settings) return null;

  const upd = <K extends keyof Settings>(key: K, patch: Partial<Settings[K]>) => {
    setSaveError(null);
    setDraft((d) => {
      const current = d[key] as unknown as Record<string, unknown>;
      const merged = { ...current, ...(patch as unknown as Record<string, unknown>) };
      return { ...d, [key]: merged } as Settings;
    });
  };

  const cancel = () => {
    setPreview(null);
    closeSettings();
  };

  const onSave = async () => {
    setSaving(true);
    setSaveError(null);
    const res = await saveSettings(draft);
    setSaving(false);
    if (res.ok) {
      closeSettings();
    } else {
      setSaveError(res.error ?? "FilePool could not save these settings.");
    }
  };

  const themes = allThemes(draft.custom_themes);
  const currentTheme = findTheme(draft);
  const customIds = draft.custom_themes.map((t) => t.id);
  const existingIds = themes.map((t) => t.id);
  const eng = capabilities?.engines;

  // ---- Theme actions (all edit the draft until Save changes) ----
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
    const copy = sanitizeTheme({ ...structuredClone(currentTheme), id, name: `${currentTheme.name} Copy`.slice(0, 48) });
    if (copy) setEditor({ theme: copy, isNew: true });
  };
  const saveThemeFromEditor = (t: Theme) => {
    setDraft((d) => {
      const exists = d.custom_themes.some((x) => x.id === t.id);
      const custom_themes = exists ? d.custom_themes.map((x) => (x.id === t.id ? t : x)) : [...d.custom_themes, t];
      return { ...d, custom_themes, appearance: { ...d.appearance, theme_id: t.id } };
    });
    setEditor(null);
    setNote({ kind: "info", text: "Theme saved in the list. Click Save changes to keep it." });
  };
  const deleteTheme = () => {
    if (!customIds.includes(currentTheme.id)) return;
    const id = currentTheme.id;
    setConfirm({
      title: `Delete "${currentTheme.name}"?`,
      text: "This custom theme leaves the list. Click Save changes to keep the change.",
      label: "Delete theme",
      danger: true,
      run: async () => {
        setDraft((d) => ({
          ...d,
          custom_themes: d.custom_themes.filter((x) => x.id !== id),
          appearance: { ...d.appearance, theme_id: d.appearance.theme_id === id ? "craft" : d.appearance.theme_id },
        }));
        setNote({ kind: "info", text: "Custom theme removed. Click Save changes to keep it." });
      },
    });
  };
  const exportTheme = async () => {
    try {
      const path = await pickSavePath("Export theme", `${currentTheme.id}.filepool-theme.json`, ["json"], "FilePool theme");
      if (!path) return;
      await api.writeTextFile(path, JSON.stringify(currentTheme, null, 2));
      setNote({ kind: "success", text: `Theme "${currentTheme.name}" exported.` });
    } catch (e) {
      setNote({ kind: "error", text: `Theme was not exported: ${errorText(e)}` });
    }
  };
  const importTheme = async () => {
    try {
      const path = await pickFile("Import theme file", ["json"]);
      if (!path) return;
      const text = await api.readTextFile(path);
      const theme = themeFromText(text, existingIds);
      if (!theme) {
        setNote({ kind: "error", text: "This file is not a valid FilePool theme." });
        return;
      }
      setDraft((d) => ({
        ...d,
        custom_themes: [...d.custom_themes.filter((x) => x.id !== theme.id), theme],
        appearance: { ...d.appearance, theme_id: theme.id },
      }));
      setNote({ kind: "success", text: `Theme "${theme.name}" imported. Click Save changes to keep it.` });
    } catch (e) {
      setNote({ kind: "error", text: `Theme was not imported: ${errorText(e)}` });
    }
  };

  // ---- Settings file, engines, Windows, temp ----
  const exportSettings = async () => {
    if (dirty) {
      setNote({ kind: "info", text: "Save your changes first, then export." });
      return;
    }
    try {
      const path = await pickSavePath("Export FilePool settings", "filepool-settings.json", ["json"], "JSON");
      if (!path) return;
      await api.exportSettings(path);
      setNote({ kind: "success", text: "Settings exported." });
    } catch (e) {
      setNote({ kind: "error", text: `Settings were not exported: ${errorText(e)}` });
    }
  };
  const importSettings = async () => {
    try {
      const path = await pickFile("Import FilePool settings", ["json"]);
      if (!path) return;
      const fresh = await api.importSettings(path);
      useApp.setState({ settings: fresh, previewSettings: null });
      setDraft(structuredClone(fresh));
      void refreshCapabilities();
      void refreshShell();
      setNote({ kind: "success", text: "Settings imported. Invalid values were corrected." });
    } catch (e) {
      setNote({ kind: "error", text: `Settings were not imported: ${errorText(e)}` });
    }
  };
  const resetAll = () => {
    setConfirm({
      title: "Reset all settings to their defaults?",
      text: "Every setting, including custom themes and engine paths, goes back to the first-time value. History and your files stay as they are.",
      label: "Reset all",
      danger: true,
      run: async () => {
        try {
          const fresh = await api.resetSettings();
          useApp.setState({ settings: fresh, previewSettings: null });
          setDraft(structuredClone(fresh));
          void refreshCapabilities();
          void refreshShell();
          setNote({ kind: "success", text: "All settings were reset to their defaults." });
        } catch (e) {
          setNote({ kind: "error", text: `Settings were not reset: ${errorText(e)}` });
        }
      },
    });
  };
  const recheckEngines = async () => {
    setChecking(true);
    await refreshCapabilities();
    setChecking(false);
    setNote({ kind: "info", text: "Tool check finished with the saved paths." });
  };
  const registerShell = async () => {
    try {
      const status = await api.windowsShellRegister();
      const fresh = await api.getSettings();
      useApp.setState({ shell: status, settings: fresh });
      setNote({ kind: "success", text: `Explorer menu added (${status.verb_count} entries).` });
    } catch (e) {
      setNote({ kind: "error", text: `Explorer menu was not added: ${errorText(e)}` });
    }
  };
  const unregisterShell = () => {
    setConfirm({
      title: "Remove all Explorer menu entries?",
      text: "FilePool leaves the right-click menu of Explorer until you add it again.",
      label: "Remove entries",
      danger: true,
      run: async () => {
        try {
          const status = await api.windowsShellUnregister();
          const fresh = await api.getSettings();
          useApp.setState({ shell: status, settings: fresh });
          setNote({ kind: "success", text: "Explorer menu entries removed." });
        } catch (e) {
          setNote({ kind: "error", text: `Explorer menu entries were not removed: ${errorText(e)}` });
        }
      },
    });
  };
  const clearTemp = () => {
    setConfirm({
      title: "Clear temporary files now?",
      text: "Only files inside the FilePool temporary folder are removed. Your files stay as they are.",
      label: "Clear temp files",
      run: async () => {
        try {
          const freed = await api.clearTemp();
          setNote({ kind: "success", text: freed > 0 ? `Removed ${formatBytes(freed)} of temporary files.` : "The temporary folder is already empty." });
        } catch (e) {
          setNote({ kind: "error", text: `Temporary files were not cleared: ${errorText(e)}` });
        }
      },
    });
  };
  const pickBg = async () => {
    try {
      const picked = await pickFile("Choose background image", ["png", "jpg", "jpeg", "webp", "gif", "bmp"]);
      if (!picked) return;
      await api.readImageDataUrl(picked);
      upd("appearance", { background_image: picked });
    } catch (e) {
      setNote({ kind: "error", text: `This image cannot be used: ${errorText(e)}` });
    }
  };
  const pickEngine = async (title: string, onPick: (path: string) => void) => {
    const picked = await pickFile(title, ["exe"]);
    if (picked) onPick(picked);
  };

  const c = draft.conversion;
  const comp = draft.compression;
  const enh = draft.enhancement;
  const arc = draft.archive;

  const renderSection = () => {
    switch (section) {
      case "general":
        return (
          <>
            <Row name="Remember recent files" hint="Keep a local list of files you worked on. Stored only on this PC.">
              <Toggle label="Remember recent files" checked={draft.general.remember_recent} onChange={(v) => upd("general", { remember_recent: v })} />
            </Row>
            <Row name="Recent files limit" hint="How many recent files to keep (5–200).">
              <Num label="Recent files limit" value={draft.general.recent_limit} min={5} max={200} onChange={(v) => upd("general", { recent_limit: v })} />
            </Row>
          </>
        );

      case "appearance":
        return (
          <>
            <Row name="Theme" hint="20 built-in themes with a light and dark look, plus your own themes.">
              <select className="fp-select" value={currentTheme.id} onChange={(e) => upd("appearance", { theme_id: e.target.value })} aria-label="Theme">
                {themes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {customIds.includes(t.id) ? " (yours)" : ""}
                  </option>
                ))}
              </select>
              <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => openSettings("themes")}>
                Manage themes
              </button>
            </Row>
            <Row name="Light or dark look" hint="The quick Theme button on top uses the same choice.">
              <select className="fp-select" value={draft.appearance.theme_variant} onChange={(e) => upd("appearance", { theme_variant: e.target.value as "dark" | "light" })} aria-label="Light or dark look">
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </Row>
            <Row name="Density" hint="Space between rows and controls.">
              <select className="fp-select" value={draft.appearance.density} onChange={(e) => upd("appearance", { density: e.target.value as Settings["appearance"]["density"] })} aria-label="Density">
                <option value="compact">Compact</option>
                <option value="comfortable">Comfortable</option>
                <option value="spacious">Spacious</option>
              </select>
            </Row>
            <Row name="Icon size">
              <select className="fp-select" value={draft.appearance.icon_size} onChange={(e) => upd("appearance", { icon_size: e.target.value as Settings["appearance"]["icon_size"] })} aria-label="Icon size">
                <option value="small">Small</option>
                <option value="medium">Medium</option>
                <option value="large">Large</option>
              </select>
            </Row>
            <Row name="Corner style">
              <select className="fp-select" value={draft.appearance.corner_style} onChange={(e) => upd("appearance", { corner_style: e.target.value as "rounded" | "square" })} aria-label="Corner style">
                <option value="rounded">Rounded</option>
                <option value="square">Square</option>
              </select>
            </Row>
            <Row name="Corner roundness" hint="Used when the corner style is rounded (0–20 px).">
              <Range label="Corner roundness" value={draft.appearance.corner_radius} min={0} max={20} disabled={draft.appearance.corner_style === "square"} onChange={(v) => upd("appearance", { corner_radius: v })} format={(v) => `${v}px`} />
            </Row>
            <Row name="Border width" hint="0–4 px.">
              <Range label="Border width" value={draft.appearance.border_width} min={0} max={4} onChange={(v) => upd("appearance", { border_width: v })} format={(v) => `${v}px`} />
            </Row>
            <Row name="Shadow strength" hint="0 = no shadows, 100 = strongest.">
              <Range label="Shadow strength" value={draft.appearance.shadow_intensity} min={0} max={100} onChange={(v) => upd("appearance", { shadow_intensity: v })} format={(v) => `${v}%`} />
            </Row>
            <Row name="Short animations" hint="Small changes on buttons and panels.">
              <Toggle label="Short animations" checked={draft.appearance.animations} onChange={(v) => upd("appearance", { animations: v })} />
            </Row>
            <Row name="Reduce motion" hint="Turns off all movement and fades.">
              <Toggle label="Reduce motion" checked={draft.appearance.reduced_motion} onChange={(v) => upd("appearance", { reduced_motion: v })} />
            </Row>
            <Row name="Background image" hint="A local picture shown dimly behind the window. PNG, JPG, WebP, GIF or BMP, up to 16 MB.">
              <input className="fp-input" value={draft.appearance.background_image} placeholder="No background image" title={draft.appearance.background_image} onChange={(e) => upd("appearance", { background_image: e.target.value })} aria-label="Background image" />
              <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void pickBg()}>
                <FolderOpen size={14} /> Choose…
              </button>
              {draft.appearance.background_image && (
                <button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={() => upd("appearance", { background_image: "" })}>
                  Clear
                </button>
              )}
            </Row>
            <Row name="Background strength" hint="How strong the picture shows (0–80%).">
              <Range label="Background strength" value={draft.appearance.background_opacity} min={0} max={80} onChange={(v) => upd("appearance", { background_opacity: v })} format={(v) => `${v}%`} />
            </Row>
          </>
        );

      case "themes":
        return (
          <>
            <div className="fp-inline fp-wrap">
              <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={newTheme}>
                <Plus size={14} /> New theme
              </button>
              <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void importTheme()}>
                <Upload size={14} /> Import theme
              </button>
              <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void exportTheme()}>
                <Download size={14} /> Export theme
              </button>
              <span className="fp-spacer" />
              <span className="fp-help">
                Current look: {draft.appearance.theme_variant === "light" ? "Light" : "Dark"} palette
              </span>
            </div>
            <div className="fp-theme-grid fp-theme-grid-settings">
              {themes.map((t) => {
                const p = paletteFor(t, draft.appearance.theme_variant);
                const active = t.id === draft.appearance.theme_id;
                return (
                  <button key={t.id} className={`fp-theme-card${active ? " fp-theme-picked" : ""}`} title={t.name} aria-pressed={active} onClick={() => upd("appearance", { theme_id: t.id })}>
                    <ThemeSwatch palette={p} />
                    <span className="fp-theme-name">
                      {t.name}
                      {customIds.includes(t.id) ? " · yours" : ""}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="fp-inline fp-wrap">
              <span className="fp-help">
                Picked: <b>{currentTheme.name}</b> ({customIds.includes(currentTheme.id) ? "your theme" : "built-in theme"})
              </span>
              <span className="fp-spacer" />
              {customIds.includes(currentTheme.id) && (
                <>
                  <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={editTheme}>
                    <Pencil size={14} /> Edit colors
                  </button>
                  <button className="fp-btn fp-btn-danger fp-btn-sm" onClick={deleteTheme}>
                    <Trash2 size={14} /> Delete
                  </button>
                </>
              )}
              <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={duplicateTheme}>
                <Copy size={14} /> Copy as my theme
              </button>
            </div>
            <p className="fp-help">Your own themes can be changed with a color picker and hex values, with a live preview. Each theme has a light and a dark palette. Changes stay here until you click Save changes.</p>
          </>
        );

      case "typography":
        return (
          <>
            <datalist id="fp-fonts">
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
            <Row name="Text font" hint="Any font name installed on Windows.">
              <input className="fp-input" list="fp-fonts" value={draft.typography.font_family} onChange={(e) => upd("typography", { font_family: e.target.value })} aria-label="Text font" />
            </Row>
            <Row name="Text size" hint="11–22 px. Applies to every screen.">
              <Range label="Text size" value={draft.typography.font_size} min={11} max={22} onChange={(v) => upd("typography", { font_size: v })} format={(v) => `${v}px`} />
            </Row>
            <Row name="Text weight">
              <select className="fp-select" value={draft.typography.font_weight} onChange={(e) => upd("typography", { font_weight: Number(e.target.value) })} aria-label="Text weight">
                <option value={300}>Light (300)</option>
                <option value={400}>Regular (400)</option>
                <option value={500}>Medium (500)</option>
                <option value={600}>Semibold (600)</option>
                <option value={700}>Bold (700)</option>
                <option value={800}>Extra bold (800)</option>
              </select>
            </Row>
            <Row name="Window zoom" hint="Makes the whole window bigger or smaller (75–150%).">
              <Range label="Window zoom" value={draft.typography.ui_scale} min={75} max={150} onChange={(v) => upd("typography", { ui_scale: v })} format={(v) => `${v}%`} />
            </Row>
            <Row name="Code font" hint="Used for folder paths and color codes.">
              <input className="fp-input" list="fp-fonts" value={draft.typography.mono_font_family} onChange={(e) => upd("typography", { mono_font_family: e.target.value })} aria-label="Code font" />
            </Row>
            <Row name="Code text size" hint="10–20 px.">
              <Range label="Code text size" value={draft.typography.mono_font_size} min={10} max={20} onChange={(v) => upd("typography", { mono_font_size: v })} format={(v) => `${v}px`} />
            </Row>
          </>
        );

      case "files":
        return (
          <>
            <Row name="Default output folder" hint="Empty = next to the original file. Each task can still pick another folder.">
              <input className="fp-input fp-input-wide" value={draft.file_handling.default_output_dir} placeholder="Same folder as the original" onChange={(e) => upd("file_handling", { default_output_dir: e.target.value })} aria-label="Default output folder" />
              <button
                className="fp-btn fp-btn-secondary fp-btn-sm"
                onClick={async () => {
                  const dir = await pickFolder("Choose default output folder");
                  if (dir) upd("file_handling", { default_output_dir: dir });
                }}
              >
                <FolderOpen size={14} /> Browse
              </button>
            </Row>
            <Row name="Replace a file FilePool made before" hint="Off by default. Old originals are never touched, even when this is on: a file is only replaced when it is not one of the input files.">
              <Toggle label="Replace output files" checked={draft.file_handling.overwrite_existing} onChange={(v) => upd("file_handling", { overwrite_existing: v })} />
            </Row>
          </>
        );

      case "conversion":
        return (
          <>
            <Row name="Photo quality" hint="Used when converting to JPG (1–100).">
              <Range label="Photo quality" value={c.image_quality} min={1} max={100} onChange={(v) => upd("conversion", { image_quality: v })} />
            </Row>
            <Row name="Audio quality" hint="32–320 kbps for lossy audio formats.">
              <Num label="Audio quality" value={c.audio_bitrate_kbps} min={32} max={320} onChange={(v) => upd("conversion", { audio_bitrate_kbps: v })} />
            </Row>
            <Row name="Video quality" hint="0–51. Lower = better quality and larger file. 23 is a good default.">
              <Range label="Video quality" value={c.video_crf} min={0} max={51} onChange={(v) => upd("conversion", { video_crf: v })} />
            </Row>
            <Row name="Photo format to pick first" hint="Pre-selected in Converter for photo files.">
              <select className="fp-select" value={c.image_format} onChange={(e) => upd("conversion", { image_format: e.target.value })} aria-label="Photo format to pick first">
                {["png", "jpg", "bmp", "tiff", "gif", "ico"].map((f) => (
                  <option key={f} value={f}>
                    {f.toUpperCase()}
                  </option>
                ))}
              </select>
            </Row>
            <Row name="Audio format to pick first">
              <select className="fp-select" value={c.audio_format} onChange={(e) => upd("conversion", { audio_format: e.target.value })} aria-label="Audio format to pick first">
                {["mp3", "wav", "flac", "ogg", "aac", "m4a"].map((f) => (
                  <option key={f} value={f}>
                    {f.toUpperCase()}
                  </option>
                ))}
              </select>
            </Row>
            <Row name="Video format to pick first">
              <select className="fp-select" value={c.video_format} onChange={(e) => upd("conversion", { video_format: e.target.value })} aria-label="Video format to pick first">
                {["mp4", "mkv", "mov", "avi", "webm"].map((f) => (
                  <option key={f} value={f}>
                    {f.toUpperCase()}
                  </option>
                ))}
              </select>
            </Row>
            <Row name="Document format to pick first">
              <select className="fp-select" value={c.document_format} onChange={(e) => upd("conversion", { document_format: e.target.value })} aria-label="Document format to pick first">
                {["pdf", "txt", "html", "rtf", "docx", "odt", "xlsx", "csv"].map((f) => (
                  <option key={f} value={f}>
                    {f.toUpperCase()}
                  </option>
                ))}
              </select>
            </Row>
            <p className="fp-help">Formats show only when the needed tool is on this PC: audio and video need FFmpeg, Office and e-book changes need LibreOffice. Photo, PDF, text, spreadsheet and archive work built in always work.</p>
          </>
        );

      case "compression":
        return (
          <>
            <Row name="Starting choice" hint="Used as the first pick in Optimizer.">
              <select className="fp-select" value={comp.preset} onChange={(e) => upd("compression", { preset: e.target.value })} aria-label="Starting choice">
                <option value="max_quality">Keep best quality</option>
                <option value="balanced">Balanced</option>
                <option value="max_compression">Smallest file</option>
                <option value="custom">My own settings (use the values below)</option>
              </select>
            </Row>
            <Row name="Photo quality" hint="1–100. Lower gives smaller photos.">
              <Range label="Photo quality" value={comp.image_quality} min={1} max={100} onChange={(v) => upd("compression", { image_quality: v })} />
            </Row>
            <Row name="Audio quality" hint="32–320 kbps for lossy audio.">
              <Num label="Audio quality" value={comp.audio_bitrate_kbps} min={32} max={320} onChange={(v) => upd("compression", { audio_bitrate_kbps: v })} />
            </Row>
            <Row name="Video quality" hint="Higher gives a smaller file with less detail (0–51).">
              <Range label="Video quality" value={comp.video_crf} min={0} max={51} onChange={(v) => upd("compression", { video_crf: v })} />
            </Row>
            <Row name="Remove PDF details" hint="Removes author, title, producer and hidden data, and packs PDF streams tighter.">
              <Toggle label="Remove PDF details" checked={comp.pdf_remove_metadata} onChange={(v) => upd("compression", { pdf_remove_metadata: v })} />
            </Row>
            <p className="fp-help">If a file cannot get smaller, the task fails with the exact before and after numbers, and no new file is kept. WAV and FLAC are not packed again.</p>
          </>
        );

      case "enhancement":
        return (
          <>
            <Row name="Starting way to improve" hint="Look better = real upscale and encode. Reach a size = add real quality to reach a size. Add padding = clearly marked extra bytes.">
              <select className="fp-select" value={enh.mode} onChange={(e) => upd("enhancement", { mode: e.target.value })} aria-label="Starting way to improve">
                <option value="quality">Look better</option>
                <option value="size">Reach a size</option>
                <option value="padding">Add padding (artificial)</option>
              </select>
            </Row>
            <Row name="Photo size up by %" hint="100–800%. Used with Look better.">
              <Num label="Photo size up by percent" value={enh.scale_percent} min={100} max={800} onChange={(v) => upd("enhancement", { scale_percent: v })} />
            </Row>
            <Row name="Sharpening style" hint="Used when a photo is made bigger.">
              <select className="fp-select" value={enh.filter} onChange={(e) => upd("enhancement", { filter: e.target.value })} aria-label="Sharpening style">
                <option value="lanczos">Sharpest (Lanczos)</option>
                <option value="bicubic">Smooth (Bicubic)</option>
                <option value="bilinear">Soft (Bilinear)</option>
                <option value="nearest">Blocky (Nearest)</option>
              </select>
            </Row>
            <Row name="Photo quality" hint="60–100 for improved photos.">
              <Range label="Photo quality" value={enh.image_quality} min={60} max={100} onChange={(v) => upd("enhancement", { image_quality: v })} />
            </Row>
            <Row name="Target size" hint="Default for Reach a size and Add padding, in MB.">
              <Num label="Target size in MB" value={enh.target_size_mb} min={0.001} step={0.1} onChange={(v) => upd("enhancement", { target_size_mb: v })} />
            </Row>
            <Row name="Audio quality" hint="32–512 kbps for audio that is saved again.">
              <Num label="Audio quality" value={enh.audio_bitrate_kbps} min={32} max={512} onChange={(v) => upd("enhancement", { audio_bitrate_kbps: v })} />
            </Row>
            <Row name="Video quality" hint="0–51. Low values (18) give a high-quality video.">
              <Range label="Video quality" value={enh.video_crf} min={0} max={51} onChange={(v) => upd("enhancement", { video_crf: v })} />
            </Row>
            <p className="fp-help">Enhancement never uses AI and never claims to restore lost detail. Padding data starts with the marker FILEPOOL-ARTIFICIAL-PADDING-BEGIN so anyone can see it is artificial.</p>
          </>
        );

      case "archive":
        return (
          <>
            <Row name="Default format" hint="Used when making archives. RAR can only be opened, not made.">
              <select className="fp-select" value={arc.default_format} onChange={(e) => upd("archive", { default_format: e.target.value })} aria-label="Default format">
                {(capabilities?.archive_create_formats ?? ["zip"]).map((f) => (
                  <option key={f} value={f}>
                    {f.toUpperCase()}
                  </option>
                ))}
              </select>
            </Row>
            <Row name="Default compression" hint="0 = store only, 9 = smallest file.">
              <Range label="Default compression" value={arc.compression_level} min={0} max={9} onChange={(v) => upd("archive", { compression_level: v })} />
            </Row>
            <Row name="Where to unpack" hint="A new folder named after the archive, or straight into the output folder.">
              <select className="fp-select" value={arc.extract_mode} onChange={(e) => upd("archive", { extract_mode: e.target.value })} aria-label="Where to unpack">
                <option value="subfolder">New folder for each archive</option>
                <option value="here">Directly in the output folder</option>
              </select>
            </Row>
            <Row name="Replace files when unpacking" hint="Off = existing files stay and the new file gets a number like ' (1)'. On = existing files are replaced.">
              <Toggle label="Replace files when unpacking" checked={arc.overwrite} onChange={(v) => upd("archive", { overwrite: v })} />
            </Row>
            <Row name="Most entries in one archive" hint="Archives with more entries are refused. Default 100,000.">
              <Num label="Most entries" value={arc.max_entries} min={1} step={1000} width={130} onChange={(v) => upd("archive", { max_entries: v })} />
            </Row>
            <Row name="Largest total size" hint="Largest unpacked size in MB. Default 20,480 MB (20 GB).">
              <Num label="Largest total size in MB" value={arc.max_total_mb} min={1} step={100} width={130} onChange={(v) => upd("archive", { max_total_mb: v })} />
            </Row>
            <Row name="Highest growth ratio" hint="Archives over 64 MB unpacked that grow more than this are refused as a possible zip bomb. Default 1000.">
              <Num label="Highest growth ratio" value={arc.max_ratio} min={1} step={10} width={130} onChange={(v) => upd("archive", { max_ratio: v })} />
            </Row>
            <Row name="Deepest folder level" hint="Entries deeper than this are refused. Default 32.">
              <Num label="Deepest folder level" value={arc.max_depth} min={1} max={256} width={110} onChange={(v) => upd("archive", { max_depth: v })} />
            </Row>
            <div className="fp-inline">
              <button
                className="fp-btn fp-btn-ghost fp-btn-sm"
                onClick={() => upd("archive", { max_entries: 100000, max_total_mb: 20480, max_ratio: 1000, max_depth: 32 })}
              >
                <RotateCcw size={14} /> Reset safety limits
              </button>
            </div>
            <p className="fp-help">Always blocked, whatever the limits: paths with "..", full paths, drive letters, network paths, Windows device names (CON, NUL, COM1…), hidden data streams, and symbolic or hard links.</p>
          </>
        );

      case "engine":
        return (
          <>
            <Row name="How many tasks at once" hint="Automatic = half of the cores, up to 4 tasks (never all cores). Low = 1. Balanced = half, 2–6. Maximum = every core. Custom = your number.">
              <select className="fp-select" value={draft.processing.cpu_mode} onChange={(e) => upd("processing", { cpu_mode: e.target.value })} aria-label="How many tasks at once">
                <option value="auto">Automatic</option>
                <option value="low">Low (1 task)</option>
                <option value="balanced">Balanced</option>
                <option value="max">Maximum</option>
                <option value="custom">My own number</option>
              </select>
            </Row>
            <Row name="Tasks at once" hint="1–128 tasks. Used only with My own number.">
              <Num label="Tasks at once" value={draft.processing.custom_threads} min={1} max={128} disabled={draft.processing.cpu_mode !== "custom"} onChange={(v) => upd("processing", { custom_threads: v })} />
            </Row>
            <Row name="Keep processing history" hint="Stores finished tasks on this PC (no passwords, no file contents).">
              <Toggle label="Keep processing history" checked={draft.processing.keep_history} onChange={(v) => upd("processing", { keep_history: v })} />
            </Row>
            <Row name="History limit" hint="10–5000 entries.">
              <Num label="History limit" value={draft.processing.history_limit} min={10} max={5000} onChange={(v) => upd("processing", { history_limit: v })} />
            </Row>
            <Row name="FFmpeg path" hint="FFmpeg is not included. Install it, or pick ffmpeg.exe here. Empty = find it on this PC.">
              <input className="fp-input fp-input-wide" value={draft.engines.ffmpeg_path} placeholder="Find ffmpeg.exe on this PC" onChange={(e) => upd("engines", { ffmpeg_path: e.target.value })} aria-label="FFmpeg path" />
              <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void pickEngine("Choose ffmpeg.exe", (p) => upd("engines", { ffmpeg_path: p }))}>
                <FolderOpen size={14} /> Browse
              </button>
            </Row>
            <Row name="LibreOffice path" hint="Optional. Needed for Word, Excel, PowerPoint and OpenDocument changes. Empty = find soffice.exe on this PC.">
              <input className="fp-input fp-input-wide" value={draft.engines.soffice_path} placeholder="Find soffice.exe on this PC" onChange={(e) => upd("engines", { soffice_path: e.target.value })} aria-label="LibreOffice path" />
              <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void pickEngine("Choose soffice.exe", (p) => upd("engines", { soffice_path: p }))}>
                <FolderOpen size={14} /> Browse
              </button>
            </Row>
            <Row name="7-Zip path" hint="7-Zip is not included. Empty = find 7z.exe on this PC. RAR opening also works without it.">
              <input className="fp-input fp-input-wide" value={draft.engines.sevenzip_path} placeholder="Find 7z.exe on this PC" onChange={(e) => upd("engines", { sevenzip_path: e.target.value })} aria-label="7-Zip path" />
              <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void pickEngine("Choose 7z.exe", (p) => upd("engines", { sevenzip_path: p }))}>
                <FolderOpen size={14} /> Browse
              </button>
            </Row>
            <div className="fp-inline">
              <span className="fp-row-label fp-grow">Tool status</span>
              <button className="fp-btn fp-btn-secondary fp-btn-sm" disabled={checking} onClick={() => void recheckEngines()}>
                <RefreshCw size={14} /> {checking ? "Checking…" : "Check tools again"}
              </button>
            </div>
            <div className="fp-dep-list">
              {(eng?.dependencies ?? []).map((dep) => (
                <div key={dep.id} className="fp-dep">
                  <div className="fp-dep-top">
                    <b>{dep.name}</b>
                    {dep.found && dep.functional ? (
                      <span className="fp-status fp-status-ok">Ready</span>
                    ) : dep.found ? (
                      <span className="fp-status fp-status-warn">Found, not usable</span>
                    ) : (
                      <span className="fp-status fp-status-err">Missing</span>
                    )}
                    {dep.source && (
                      <span className="fp-status">
                        {dep.source === "bundled"
                          ? "App tools folder"
                          : dep.source === "configured"
                            ? "From Settings"
                            : dep.source === "environment"
                              ? "Environment variable"
                              : dep.source === "path"
                                ? "System PATH"
                                : dep.source === "system"
                                  ? "Installed"
                                  : dep.source}
                      </span>
                    )}
                  </div>
                  {dep.version && <span className="fp-help">{dep.version}</span>}
                  {dep.path && (
                    <span className="fp-help fp-mono" title={dep.path}>
                      {dep.path}
                    </span>
                  )}
                  {!(dep.found && dep.functional) && <span className="fp-help">{dep.found ? dep.detail : dep.install_hint}</span>}
                  {!dep.found && (
                    <div className="fp-inline">
                      <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void api.openUrl(dep.download_url).catch((e) => setNote({ kind: "error", text: errorText(e) }))}>
                        <Download size={14} /> Open download page
                      </button>
                      <span className="fp-help fp-mono fp-ellipsis" title={dep.download_url}>
                        {dep.download_url}
                      </span>
                    </div>
                  )}
                </div>
              ))}
              {!eng && <p className="fp-help">No tool status yet. Press Check tools again.</p>}
            </div>
            <p className="fp-help">Path changes apply after you click Save changes. When a tool is missing, its formats stay hidden and tasks that need it fail with a message that says what to install.</p>
          </>
        );

      case "windows":
        return (
          <>
            <div className="fp-inline fp-wrap">
              {shell.installed ? (
                <span className="fp-status fp-status-ok">Explorer menu is on ({shell.verb_count} entries)</span>
              ) : (
                <span className="fp-status fp-status-warn">Explorer menu is off</span>
              )}
              <span className="fp-spacer" />
              <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void registerShell()}>
                <Plus size={14} /> Add menu entries now
              </button>
              <button className="fp-btn fp-btn-danger fp-btn-sm" onClick={unregisterShell}>
                <Trash2 size={14} /> Remove all entries
              </button>
            </div>
            <Row name="Right-click menu in Explorer" hint="Adds FilePool to the right-click menu of files and folders. Stored only for your Windows user. Uninstalling FilePool removes them.">
              <Toggle label="Right-click menu in Explorer" checked={draft.windows.enabled} onChange={(v) => setDraft((d) => ({ ...d, windows: { ...d.windows, enabled: v } }))} />
            </Row>
            <Row name="Convert with FilePool" hint="Photos, audio, video, PDF, documents, spreadsheets, slides and e-books.">
              <Toggle label="Convert with FilePool" checked={draft.windows.convert} onChange={(v) => toggleWindowVerb("convert", v)} />
            </Row>
            <Row name="Make smaller with FilePool" hint="Photos, PDF, audio and video files.">
              <Toggle label="Make smaller with FilePool" checked={draft.windows.optimize} onChange={(v) => toggleWindowVerb("optimize", v)} />
            </Row>
            <Row name="Improve with FilePool" hint="Photos, audio and video files.">
              <Toggle label="Improve with FilePool" checked={draft.windows.enhance} onChange={(v) => toggleWindowVerb("enhance", v)} />
            </Row>
            <Row name="Add to FilePool archive" hint="Folders and the folder background menu.">
              <Toggle label="Add to FilePool archive" checked={draft.windows.create_archive} onChange={(v) => toggleWindowVerb("create_archive", v)} />
            </Row>
            <Row name="Extract with FilePool" hint="Archive files: ZIP, 7Z, RAR, TAR, GZ, BZ2, XZ.">
              <Toggle label="Extract with FilePool" checked={draft.windows.extract_archive} onChange={(v) => toggleWindowVerb("extract_archive", v)} />
            </Row>
            <Row name="Open with FilePool" hint="A general entry on every file and folder.">
              <Toggle label="Open with FilePool" checked={draft.windows.open_with} onChange={(v) => toggleWindowVerb("open_with", v)} />
            </Row>
            <p className="fp-help">Menu entries point to this FilePool.exe location (useful for the portable build). Save changes writes the menu entries for the chosen types.</p>
          </>
        );

      case "privacy":
        return (
          <>
            <Notice kind="info">
              FilePool works fully offline. It has no cloud features, no accounts, no telemetry, no ads and no background service. It downloads nothing while you work. Archive and conversion passwords go straight to the tools. They are never stored in settings, history, logs or command lines.
            </Notice>
            <Row name="Clean temporary files at start" hint="Empties the FilePool temporary folder when the app opens.">
              <Toggle label="Clean temporary files at start" checked={draft.privacy.cleanup_temp_on_start} onChange={(v) => upd("privacy", { cleanup_temp_on_start: v })} />
            </Row>
            <Row name="Clean temporary files after each task" hint="Removes scratch files (for example LibreOffice profiles) when a task ends.">
              <Toggle label="Clean temporary files after each task" checked={draft.privacy.clear_temp_after_task} onChange={(v) => upd("privacy", { clear_temp_after_task: v })} />
            </Row>
            <div className="fp-inline">
              <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={clearTemp}>
                <Trash2 size={14} /> Clear temporary files now
              </button>
              <span className="fp-help">Only files inside the FilePool temporary folder are removed.</span>
            </div>
          </>
        );

      case "storage":
        return (
          <>
            <Row name="Temporary folder" hint="Empty = the temp folder inside the FilePool data folder. Used for scratch files and LibreOffice profiles.">
              <input className="fp-input fp-input-wide" value={draft.storage.temp_dir} placeholder="Default (data folder)" onChange={(e) => upd("storage", { temp_dir: e.target.value })} aria-label="Temporary folder" />
              <button
                className="fp-btn fp-btn-secondary fp-btn-sm"
                onClick={async () => {
                  const dir = await pickFolder("Choose temporary folder");
                  if (dir) upd("storage", { temp_dir: dir });
                }}
              >
                <FolderOpen size={14} /> Browse
              </button>
            </Row>
            <Row name="Data folder" hint={appInfo?.portable ? "Portable mode: data is stored in the 'data' folder next to FilePool.exe." : "Portable mode is used when a file named portable.txt is next to FilePool.exe."}>
              <span className="fp-mono fp-ellipsis" title={appInfo?.app_dir}>
                {appInfo?.app_dir ?? "—"}
              </span>
              <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => appInfo && void api.openInExplorer(appInfo.app_dir, false).catch((e) => setNote({ kind: "error", text: errorText(e) }))}>
                <FolderOpen size={14} /> Open
              </button>
            </Row>
            <Row name="Settings file">
              <span className="fp-mono fp-ellipsis" title={appInfo?.config_path}>
                {appInfo?.config_path ?? "—"}
              </span>
            </Row>
            <Row name="History file">
              <span className="fp-mono fp-ellipsis" title={appInfo?.history_path}>
                {appInfo?.history_path ?? "—"}
              </span>
            </Row>
            <Row name="Recent files list">
              <span className="fp-mono fp-ellipsis" title={appInfo?.recent_path}>
                {appInfo?.recent_path ?? "—"}
              </span>
            </Row>
            <Row name="Current temporary folder">
              <span className="fp-mono fp-ellipsis" title={appInfo?.temp_dir}>
                {appInfo?.temp_dir ?? "—"}
              </span>
            </Row>
            <p className="fp-help">Settings are written to settings.json in one safe step. A damaged settings file is copied to settings.corrupt.json and defaults are used. Temporary folder changes apply after you save.</p>
          </>
        );

      case "about":
        return (
          <>
            <div className="fp-about-head">
              <span className="fp-about-name">FilePool {appInfo?.version ?? ""}</span>
              <span className="fp-help">A small offline Windows tool: convert, make smaller, improve and zip files.</span>
              <div className="fp-inline fp-wrap">
                <span className="fp-status fp-status-ok">Offline</span>
                <span className="fp-status">No telemetry</span>
                <span className="fp-status">No accounts</span>
                <span className="fp-status">Built with Tauri 2, React and Rust</span>
                {appInfo?.portable && <span className="fp-status">Portable</span>}
              </div>
            </div>
            <Row name="Built-in tools" hint="Photos (PNG, JPG, WebP read, BMP, GIF, TIFF, ICO), PDF (text, text to PDF, details removal, tighter streams), text, HTML, RTF, spreadsheets (CSV, XLSX, XLS, ODS read; CSV and XLSX write), archives (ZIP and 7Z with AES-256, RAR open, TAR, GZ, BZ2, XZ).">
              <></>
            </Row>
            <Row name="Optional outside tools" hint="FFmpeg and FFprobe (audio and video), 7-Zip (RAR open) and LibreOffice (Word, Excel, PowerPoint and OpenDocument) are not included. FilePool finds them in a tools folder next to the app, on PATH, in the standard install folders, in the Windows registry, or at the paths in Processing Engine.">
              <></>
            </Row>
            <Row name="Known limits" hint="RAR can be opened but not made. WebP can be read but not written. Photo improvement uses real resampling, not AI, and does not restore lost detail. PDF making smaller does not shrink photos inside a PDF. Padding adds marked artificial bytes, not quality.">
              <></>
            </Row>
            <div className="fp-inline fp-wrap">
              <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void exportSettings()}>
                <Download size={14} /> Export settings
              </button>
              <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void importSettings()}>
                <Upload size={14} /> Import settings
              </button>
              <span className="fp-spacer" />
              <button className="fp-btn fp-btn-danger fp-btn-sm" onClick={resetAll}>
                <RotateCcw size={14} /> Reset all settings
              </button>
            </div>
          </>
        );

      default:
        return null;
    }
  };

  const toggleWindowVerb = (key: "convert" | "optimize" | "enhance" | "create_archive" | "extract_archive" | "open_with", value: boolean) => {
    setDraft((d) => ({ ...d, windows: { ...d.windows, [key]: value } }));
  };

  return (
    <>
      <Modal width={960} height={680} labelledBy="fp-settings-title" onClose={cancel}>
        <div className="fp-settings">
          <div className="fp-settings-head">
            <h2 id="fp-settings-title" className="fp-dialog-title">
              Settings
            </h2>
            <button className="fp-icon-btn" onClick={cancel} aria-label="Close Settings" title="Close">
              <X size={18} />
            </button>
          </div>
          <div className="fp-settings-body">
            <nav className="fp-settings-nav" aria-label="Settings sections">
              {SECTIONS.map((s) => (
                <button key={s.id} className={`fp-settings-tab${section === s.id ? " fp-settings-tab-picked" : ""}`} aria-current={section === s.id ? "page" : undefined} onClick={() => openSettings(s.id)}>
                  {s.label}
                </button>
              ))}
            </nav>
            <div className="fp-settings-content fp-scroll-y">
              {note && (
                <Notice kind={note.kind} actions={<button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={() => setNote(null)}>Close</button>}>
                  {note.text}
                </Notice>
              )}
              {renderSection()}
            </div>
          </div>
          <div className="fp-settings-foot">
            {saveError ? (
              <span className="fp-error-line fp-grow" role="alert">
                {saveError}
              </span>
            ) : (
              <span className="fp-help fp-grow">{dirty ? "You have unsaved changes. Appearance is previewed live." : "All changes are saved."}</span>
            )}
            <button className="fp-btn fp-btn-ghost" onClick={cancel}>
              Cancel
            </button>
            <button className="fp-btn fp-btn-primary" disabled={!dirty || saving} onClick={() => void onSave()}>
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>
      </Modal>

      {editor && (
        <ThemeEditorDialog
          initial={editor.theme}
          isNew={editor.isNew}
          existingIds={existingIds}
          onSave={saveThemeFromEditor}
          onCancel={() => setEditor(null)}
        />
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          text={confirm.text}
          confirmLabel={confirm.label}
          danger={confirm.danger}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            const run = confirm.run;
            setConfirm(null);
            await run();
          }}
        />
      )}
    </>
  );
}
