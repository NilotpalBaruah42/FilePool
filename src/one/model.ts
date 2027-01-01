// Shared plain-language helpers for the one-window FilePool UI.
import type { FileKind, Operation } from "../api/types";

export type TaskId = "convert" | "optimize" | "enhance" | "archive";
export type ToolId = "converter" | "optimizer" | "enhancer" | "archive";

/** What the last run used, so a failed file can be retried. Never holds a password. */
export interface LastRun {
  operation: Operation;
  output_dir: string | null;
  overwrite: boolean;
}

export const TASK_TITLES: Record<TaskId, string> = {
  convert: "Convert",
  optimize: "Make smaller",
  enhance: "Improve quality",
  archive: "Zip / Unzip",
};

export const TOOL_NAMES: Record<ToolId, string> = {
  converter: "Converter",
  optimizer: "Optimizer",
  enhancer: "Enhancer",
  archive: "Archive Manager",
};

export function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/** Turns a backend error into a short plain sentence. */
export function plainError(raw: string | null | undefined): string {
  const t = (raw ?? "").toLowerCase();
  if (/password|encrypt|decrypt/.test(t)) return "This file is locked. It needs the right password.";
  if (/libreoffice|soffice/.test(t)) return "This file needs LibreOffice. Install it, then try again.";
  if (/no such file|not found|does not exist|cannot find/.test(t)) return "FilePool could not find this file.";
  if (/corrupt|invalid|damaged|truncat|unsupported format/.test(t)) return "This file looks damaged or is not supported.";
  if (/larger|bigger|not smaller|no gain|already smaller|no space saved/.test(t)) return "FilePool could not make this file smaller.";
  if (/locked|being used|in use/.test(t)) return "The file is locked by another app. Close it, then try again.";
  return "FilePool could not finish this file.";
}

export function needsLibreOffice(kind: FileKind): boolean {
  return kind === "document" || kind === "spreadsheet" || kind === "presentation";
}

/** Maps an Explorer right-click action to a task tile. */
export function actionTask(action: string): TaskId | null {
  switch (action) {
    case "convert":
      return "convert";
    case "optimize":
      return "optimize";
    case "enhance":
      return "enhance";
    case "archive_create":
    case "archive_extract":
    case "archive_test":
      return "archive";
    default:
      return null;
  }
}

/** Plain description of what a task's working state does. */
export function workingTitle(task: TaskId, unzip: boolean): string {
  if (task === "convert") return "Converting your files…";
  if (task === "optimize") return "Making your files smaller…";
  if (task === "enhance") return "Improving your files…";
  return unzip ? "Unzipping your files…" : "Packing your files…";
}

/** Action name for a single task row, in plain words. */
export function plainOperation(label: string): string {
  const t = label.toLowerCase();
  if (t.includes("convert")) return "Convert";
  if (t.includes("optimize") || t.includes("compress")) return "Make smaller";
  if (t.includes("enhance") || t.includes("expand") || t.includes("padding")) return "Improve";
  if (t.includes("extract")) return "Unzip";
  if (t.includes("archive") || t.includes("create")) return "Zip";
  if (t.includes("test")) return "Test archive";
  return label;
}
