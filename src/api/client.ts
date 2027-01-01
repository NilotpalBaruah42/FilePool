// Thin typed wrappers around the Tauri commands. No shell access, no network.
import { invoke } from "@tauri-apps/api/core";
import type {
  AppInfo,
  ArchiveInfo,
  Capabilities,
  CliAction,
  FileEntry,
  HistoryRecord,
  JobRequest,
  Settings,
  ShellStatus,
  TaskItem,
} from "./types";

export const api = {
  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings) => invoke<Settings>("save_settings", { settings }),
  resetSettings: () => invoke<Settings>("reset_settings"),
  exportSettings: (path: string) => invoke<void>("export_settings", { path }),
  importSettings: (path: string) => invoke<Settings>("import_settings", { path }),

  getCapabilities: () => invoke<Capabilities>("get_capabilities"),
  getAppInfo: () => invoke<AppInfo>("get_app_info"),

  inspectPaths: (paths: string[]) => invoke<FileEntry[]>("inspect_paths", { paths }),
  readTextFile: (path: string) => invoke<string>("read_text_file", { path }),
  writeTextFile: (path: string, content: string) => invoke<void>("write_text_file", { path, content }),
  readImageDataUrl: (path: string) => invoke<string>("read_image_data_url", { path }),
  openInExplorer: (path: string, reveal: boolean) => invoke<void>("open_in_explorer", { path, reveal }),
  openUrl: (url: string) => invoke<void>("open_url", { url }),

  enqueueJobs: (request: JobRequest) => invoke<string[]>("enqueue_jobs", { request }),
  getQueue: () => invoke<TaskItem[]>("get_queue"),
  pauseQueue: () => invoke<void>("pause_queue"),
  resumeQueue: () => invoke<void>("resume_queue"),
  cancelTask: (id: string) => invoke<void>("cancel_task", { id }),
  cancelAllTasks: () => invoke<void>("cancel_all_tasks"),
  retryTask: (id: string) => invoke<void>("retry_task", { id }),
  removeTask: (id: string) => invoke<void>("remove_task", { id }),
  clearFinishedTasks: () => invoke<void>("clear_finished_tasks"),

  getHistory: () => invoke<HistoryRecord[]>("get_history"),
  clearHistory: () => invoke<void>("clear_history"),
  removeHistory: (id: string) => invoke<void>("remove_history", { id }),
  exportHistory: (path: string) => invoke<void>("export_history", { path }),

  listArchive: (path: string, password?: string | null) => invoke<ArchiveInfo>("list_archive", { path, password: password ?? null }),

  windowsShellStatus: () => invoke<ShellStatus>("windows_shell_status"),
  windowsShellRegister: () => invoke<ShellStatus>("windows_shell_register"),
  windowsShellUnregister: () => invoke<ShellStatus>("windows_shell_unregister"),

  clearTemp: () => invoke<number>("clear_temp"),
  takeCliActions: () => invoke<CliAction[]>("take_cli_actions"),
};

/** Error text from an invoke failure. */
export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return String(e);
}

