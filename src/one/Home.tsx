// Main page: drop card or file tray, four plain task tiles, and All tools (always visible).
import { useMemo } from "react";
import {
  Archive,
  ArrowRight,
  Clock,
  ListChecks,
  Minus,
  Plus,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from "lucide-react";
import { useApp } from "../store";
import { CaptionRule, Tray } from "./common";
import { pickFiles } from "./pickers";
import type { TaskId, ToolId } from "./model";

const CHANGE_TOOLS: { id: ToolId; name: string; desc: string; icon: typeof ArrowRight }[] = [
  { id: "converter", name: "Converter", desc: "Change files to another format", icon: ArrowRight },
  { id: "optimizer", name: "Optimizer", desc: "Make files smaller with exact control", icon: SlidersHorizontal },
  { id: "enhancer", name: "Enhancer", desc: "Improve photos and videos, or reach a size", icon: Sparkles },
  { id: "archive", name: "Archive Manager", desc: "Zip, unzip, browse and test archives", icon: Archive },
];

export function Home() {
  const files = useApp((s) => s.topFiles);
  const capabilities = useApp((s) => s.capabilities);
  const addEntries = useApp((s) => s.addEntries);
  const removeFile = useApp((s) => s.removeFile);
  const clearFiles = useApp((s) => s.clearFiles);
  const navigate = useApp((s) => s.navigate);
  const openSettings = useApp((s) => s.openSettings);

  const conversions = capabilities?.conversions ?? {};
  const optKinds = capabilities?.optimize_kinds ?? [];
  const enhKinds = capabilities?.enhance_kinds ?? [];

  const enabled: Record<TaskId, boolean> = useMemo(() => {
    const real = files.filter((f) => !f.is_dir);
    return {
      convert: real.some((f) => (conversions[f.ext] ?? []).length > 0),
      optimize: real.some((f) => optKinds.includes(f.kind)),
      enhance: real.some((f) => enhKinds.includes(f.kind)),
      archive: files.length > 0,
    };
  }, [files, conversions, optKinds, enhKinds]);

  const tiles: { id: TaskId; title: string; desc: string; reason: string; icon: typeof ArrowRight }[] = [
    { id: "convert", title: "Convert", desc: "Change to another format", reason: "Needs an image, document, audio or video file", icon: ArrowRight },
    { id: "optimize", title: "Make smaller", desc: "Make the file weigh less", reason: "Works for photos, PDF, audio and video", icon: Minus },
    { id: "enhance", title: "Improve quality", desc: "Make photos and videos look better", reason: "Works for photos and videos", icon: Sparkles },
    { id: "archive", title: "Zip / Unzip", desc: "Pack files into one, or open a zip", reason: "Add files or folders first", icon: Archive },
  ];

  const addFiles = async () => {
    const paths = await pickFiles("Choose files");
    if (paths.length > 0) {
      const added = await addEntries("top", paths);
      if (added === 0) useApp.getState().say("info", "No new files were added.");
    }
  };

  const empty = files.length === 0;

  return (
    <>
      {empty ? (
        <section className="fp-drop" aria-label="Drop files to start">
          <span className="fp-drop-ic">
            <Upload size={30} />
          </span>
          <h1 className="fp-display">Drop a file here</h1>
          <p className="fp-drop-or">or</p>
          <button className="fp-btn fp-btn-primary fp-btn-lg" onClick={() => void addFiles()}>
            <Plus size={18} /> Add files
          </button>
          <p className="fp-help fp-drop-note">Change, shrink, improve or zip files. Nothing leaves this PC.</p>
        </section>
      ) : (
        <Tray entries={files} onRemove={(p) => removeFile("top", p)} onAdd={() => void addFiles()} onClear={() => clearFiles("top")} />
      )}

      <section className="fp-section" aria-label="Tasks">
        <div className="fp-head">
          <h2 className="fp-heading">What do you want to do?</h2>
          <p className="fp-head-sub">
            {empty ? "Add a file first. All four tasks stay here." : "Pick one. New files go next to your old ones."}
          </p>
        </div>
        <div className="fp-tiles">
          {tiles.map((t) => {
            const on = !empty && enabled[t.id];
            return (
              <button
                key={t.id}
                className={`fp-tile${t.id === "convert" && on ? " fp-tile-primary" : ""}${on ? "" : " fp-tile-disabled"}`}
                disabled={!on}
                aria-disabled={!on}
                onClick={() => on && navigate({ kind: "task", task: t.id })}
              >
                <span className="fp-tile-icon">
                  <t.icon size={21} />
                </span>
                <span className="fp-tile-text">
                  <span className="fp-tile-title">{t.title}</span>
                  <span className="fp-tile-desc">{on ? t.desc : empty ? "Add a file to start." : t.reason}</span>
                </span>
                <ArrowRight className="fp-tile-chevron" size={18} />
              </button>
            );
          })}
        </div>
      </section>

      <section className="fp-section fp-alltools" aria-label="All tools">
        <CaptionRule>ALL TOOLS</CaptionRule>

        <CaptionRule>CHANGE FILES</CaptionRule>
        <div className="fp-tool-cards">
          {CHANGE_TOOLS.map((t) => (
            <button key={t.id} className="fp-tool-card" onClick={() => navigate({ kind: "tool", tool: t.id })}>
              <span className="fp-tool-ic">
                <t.icon size={19} />
              </span>
              <span className="fp-tool-text">
                <span className="fp-tool-name">{t.name}</span>
                <span className="fp-tool-desc">{t.desc}</span>
              </span>
            </button>
          ))}
        </div>

        <CaptionRule>TRACK AND SET UP</CaptionRule>
        <div className="fp-tool-rows">
          <button className="fp-tool-row" onClick={() => navigate({ kind: "queue" })}>
            <span className="fp-tool-ic">
              <ListChecks size={19} />
            </span>
            <span className="fp-tool-text">
              <span className="fp-tool-name">Queue</span>
              <span className="fp-tool-desc">Watch and control work</span>
            </span>
            <ArrowRight className="fp-tool-chevron" size={16} />
          </button>
          <button className="fp-tool-row" onClick={() => navigate({ kind: "history" })}>
            <span className="fp-tool-ic">
              <Clock size={19} />
            </span>
            <span className="fp-tool-text">
              <span className="fp-tool-name">History</span>
              <span className="fp-tool-desc">See what FilePool did before</span>
            </span>
            <ArrowRight className="fp-tool-chevron" size={16} />
          </button>
          <button className="fp-tool-row" onClick={() => openSettings()}>
            <span className="fp-tool-ic">
              <Settings size={19} />
            </span>
            <span className="fp-tool-text">
              <span className="fp-tool-name">Settings</span>
              <span className="fp-tool-desc">Folder, theme, tools and more</span>
            </span>
            <ArrowRight className="fp-tool-chevron" size={16} />
          </button>
        </div>
        <p className="fp-hint">Every tool is one click away. Files never leave this PC.</p>
      </section>
    </>
  );
}
