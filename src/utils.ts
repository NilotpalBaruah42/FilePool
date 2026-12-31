// Small pure helpers used across the UI. Covered by vitest unit tests.
import type { FileEntry, FileKind, Settings } from "./api/types";

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${units[i]}`;
}

export function formatTime(tsSeconds: number | null | undefined): string {
  if (!tsSeconds) return "—";
  const d = new Date(tsSeconds * 1000);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDuration(startSeconds: number | null | undefined, endSeconds: number | null | undefined): string {
  if (startSeconds == null || endSeconds == null || endSeconds < startSeconds) return "—";
  const secs = Math.max(0, Math.round(endSeconds - startSeconds));
  if (secs < 60) return `${secs}s`;
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  if (m < 60) return `${m}m ${s}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function basename(path: string): string {
  const parts = path.split(/[\\/]/);
  const last = parts[parts.length - 1];
  return last || path;
}

export function extOf(path: string): string {
  const name = basename(path);
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return "";
  return name.slice(dot + 1).toLowerCase();
}

export function kindLabel(kind: FileKind): string {
  switch (kind) {
    case "image":
      return "Image";
    case "audio":
      return "Audio";
    case "video":
      return "Video";
    case "pdf":
      return "PDF";
    case "document":
      return "Document";
    case "spreadsheet":
      return "Spreadsheet";
    case "presentation":
      return "Presentation";
    case "ebook":
      return "E-book";
    case "archive":
      return "Archive";
    default:
      return "File";
  }
}

export function statusLabel(status: string): string {
  switch (status) {
    case "queued":
      return "Queued";
    case "running":
      return "Running";
    case "done":
      return "Done";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    default:
      return status;
  }
}

export function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function mbToBytes(mb: number): number {
  if (!Number.isFinite(mb) || mb <= 0) return 0;
  return Math.round(mb * 1024 * 1024);
}

export function makeId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `id-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

/** Union of conversion targets for the given files, sorted. */
export function targetOptions(entries: Pick<FileEntry, "ext" | "kind">[], conversions: Record<string, string[]>): string[] {
  const set = new Set<string>();
  for (const e of entries) {
    for (const t of conversions[e.ext] ?? []) set.add(t);
  }
  return Array.from(set).sort();
}

export function supportsOperation(entry: Pick<FileEntry, "ext" | "kind">, kind: string, allowedKinds: string[]): boolean {
  if (entry.kind === "other" || entry.kind === "archive") return false;
  if (!allowedKinds.includes(entry.kind)) return false;
  return kind.length > 0 && entry.ext.length > 0;
}

/** Text warning for missing engines. Null when both engines are present or not needed yet. */
export function engineWarning(ffmpeg: boolean, libreoffice: boolean): string | null {
  const missing: string[] = [];
  if (!ffmpeg) missing.push("FFmpeg (not installed, needed for audio and video files)");
  if (!libreoffice) missing.push("LibreOffice (not installed, needed for Word, Excel and PowerPoint files)");
  if (missing.length === 0) return null;
  return `Missing tools: ${missing.join(", ")}. Other conversions still work.`;
}

/** True when the file can be converted to the chosen target on this computer. */
export function supportsTarget(
  entry: Pick<FileEntry, "ext" | "is_dir">,
  target: string,
  conversions: Record<string, string[]>,
): boolean {
  if (entry.is_dir || !target) return false;
  return (conversions[entry.ext] ?? []).includes(target);
}

/** Clear text for a mixed list where some files cannot use the chosen target. */
export function mixedTargetNotice(
  skipped: Pick<FileEntry, "name" | "kind" | "is_dir">[],
  target: string,
): string | null {
  if (skipped.length === 0 || !target) return null;
  const up = target.toUpperCase();
  const label = (f: Pick<FileEntry, "name" | "kind" | "is_dir">) => `"${f.name}" (${f.is_dir ? "folder" : kindLabel(f.kind).toLowerCase()})`;
  const list = skipped.length === 1
    ? label(skipped[0])
    : `${skipped.length} files (${skipped.slice(0, 3).map(label).join(", ")}${skipped.length > 3 ? ", ..." : ""})`;
  return `${list} cannot be converted to .${up}. Choose another target or remove those files from the list.`;
}

/** Plain name for a conversion target, for example "pdf" -> "PDF document". */
export function plainTargetLabel(ext: string): string {
  const key = ext.trim().toLowerCase();
  const labels: Record<string, string> = {
    pdf: "PDF document",
    docx: "Word document",
    xlsx: "Excel sheet",
    pptx: "PowerPoint slides",
    odt: "OpenDocument text",
    ods: "OpenDocument sheet",
    odp: "OpenDocument slides",
    txt: "Text file",
    rtf: "RTF document",
    csv: "CSV table",
    html: "HTML page",
    epub: "EPUB e-book",
    jpg: "JPG photo",
    jpeg: "JPG photo",
    png: "PNG image",
    webp: "WebP image",
    gif: "GIF image",
    bmp: "BMP image",
    tif: "TIFF image",
    tiff: "TIFF image",
    ico: "Icon file",
    svg: "SVG image",
    mp3: "MP3 audio",
    wav: "WAV audio",
    flac: "FLAC audio",
    ogg: "OGG audio",
    aac: "AAC audio",
    m4a: "M4A audio",
    opus: "Opus audio",
    mp4: "MP4 video",
    mkv: "MKV video",
    mov: "MOV video",
    webm: "WebM video",
    avi: "AVI video",
    zip: "ZIP archive",
    "7z": "7Z archive",
    tar: "TAR archive",
    gz: "GZ archive",
  };
  return labels[key] ?? `${key.toUpperCase()} file`;
}

/** True when the settings draft differs in a way that should be saved. */
export function settingsEqual(a: Settings, b: Settings): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Short summary of an engine availability object for the dashboard. */
export function engineSummary(info: { ffmpeg_available: boolean; libreoffice_available: boolean }): string {
  const parts: string[] = [];
  parts.push(info.ffmpeg_available ? "FFmpeg ready" : "FFmpeg not found");
  parts.push(info.libreoffice_available ? "LibreOffice ready" : "LibreOffice not found");
  return parts.join(" · ");
}

export const WIDGET_LABELS: Record<string, string> = {
  quick_actions: "Quick actions",
  drop: "Drop zone",
  recent_files: "Recent files",
  recent_operations: "Recent operations",
  statistics: "Statistics",
  engines: "Engine status",
  quick_archive: "Quick archive",
};
