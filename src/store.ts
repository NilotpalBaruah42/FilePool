// Central UI state (Zustand). All file work goes through the backend commands in api/client.
import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api, errorText } from "./api/client";
import type {
  AppInfo,
  Capabilities,
  FileEntry,
  HistoryRecord,
  JobRequest,
  Settings,
  ShellStatus,
  TaskItem,
} from "./api/types";
import { makeId } from "./utils";
import { actionTask, TOOL_NAMES, type LastRun, type TaskId, type ToolId } from "./one/model";

export type ArchiveView = "create" | "extract" | "browse";

export type Screen =
  | { kind: "home" }
  | { kind: "task"; task: TaskId }
  | { kind: "tool"; tool: ToolId }
  | { kind: "queue" }
  | { kind: "history" };

export type RunOrigin = { kind: "task"; task: TaskId } | { kind: "tool"; tool: ToolId };

export interface RunState {
  origin: RunOrigin;
  stage: "working" | "done";
  activeIds: string[];
  liveTasks: TaskItem[];
  resultTasks: TaskItem[];
  lastRuns: Record<string, LastRun>;
}

export type PageMessage = { kind: "info" | "success" | "warning" | "error"; text: string };

export type FileBucket = "top" | ToolId;

interface AppStore {
  ready: boolean;
  bootError: string | null;
  settings: Settings | null;
  previewSettings: Settings | null;
  capabilities: Capabilities | null;
  appInfo: AppInfo | null;
  shell: ShellStatus;
  queue: TaskItem[];
  history: HistoryRecord[];
  topFiles: FileEntry[];
  toolFiles: Record<ToolId, FileEntry[]>;
  archiveView: ArchiveView;
  screen: Screen;
  pendingTask: TaskId | null;
  run: RunState | null;
  message: PageMessage | null;
  settingsOpen: boolean;
  settingsSection: string;

  init: () => Promise<void>;
  bootstrap: () => Promise<void>;
  setPreview: (s: Settings | null) => void;
  saveSettings: (next: Settings) => Promise<{ ok: boolean; error?: string }>;
  refreshCapabilities: () => Promise<void>;
  refreshQueue: () => Promise<void>;
  refreshHistory: () => Promise<void>;
  refreshShell: () => Promise<void>;
  addEntries: (bucket: FileBucket, paths: string[]) => Promise<number>;
  removeFile: (bucket: FileBucket, path: string) => void;
  clearFiles: (bucket: FileBucket) => void;
  moveTopToTool: (tool: ToolId) => void;
  dropPaths: (paths: string[]) => Promise<void>;
  handleCli: () => Promise<void>;
  navigate: (screen: Screen) => void;
  clearPendingTask: () => void;
  setArchiveView: (v: ArchiveView) => void;
  say: (kind: PageMessage["kind"], text: string) => void;
  clearMessage: () => void;
  openSettings: (section?: string) => void;
  closeSettings: () => void;
  runJob: (request: JobRequest, origin: RunOrigin) => Promise<string | null>;
  runJobs: (requests: JobRequest[], origin: RunOrigin) => Promise<string | null>;
  cancelRun: () => Promise<void>;
  retryInput: (input: string) => Promise<string | null>;
  clearRun: () => void;
  doMoreFiles: () => void;
}

let runTimer: number | null = null;

function stopRunTimer() {
  if (runTimer !== null) {
    window.clearInterval(runTimer);
    runTimer = null;
  }
}

export const useApp = create<AppStore>((set, get) => ({
  ready: false,
  bootError: null,
  settings: null,
  previewSettings: null,
  capabilities: null,
  appInfo: null,
  shell: { installed: false, verb_count: 0 },
  queue: [],
  history: [],
  topFiles: [],
  toolFiles: { converter: [], optimizer: [], enhancer: [], archive: [] },
  archiveView: "create",
  screen: { kind: "home" },
  pendingTask: null,
  run: null,
  message: null,
  settingsOpen: false,
  settingsSection: "general",

  init: async () => {
    try {
      await listen("queue://update", () => {
        void get().refreshQueue();
      });
      await listen("history://update", () => {
        void get().refreshHistory();
      });
      await listen("cli://action", () => {
        void get().handleCli();
      });
      await get().bootstrap();
      await get().handleCli();
      set({ ready: true });
    } catch (e) {
      set({ bootError: errorText(e), ready: true });
    }
  },

  bootstrap: async () => {
    const [settings, capabilities, appInfo, queue, history, shell] = await Promise.all([
      api.getSettings(),
      api.getCapabilities(),
      api.getAppInfo(),
      api.getQueue(),
      api.getHistory(),
      api.windowsShellStatus(),
    ]);
    set({ settings, capabilities, appInfo, queue, history, shell });
  },

  setPreview: (s) => set({ previewSettings: s }),

  saveSettings: async (next) => {
    try {
      const saved = await api.saveSettings(next);
      set({ settings: saved, previewSettings: null });
      void get().refreshCapabilities();
      void get().refreshShell();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: `FilePool could not save these settings: ${errorText(e)}` };
    }
  },

  refreshCapabilities: async () => {
    try {
      set({ capabilities: await api.getCapabilities() });
    } catch {
      // Keep the previous list; the user can try again.
    }
  },

  refreshQueue: async () => {
    try {
      set({ queue: await api.getQueue() });
    } catch {
      // Ignore transient refresh errors.
    }
  },

  refreshHistory: async () => {
    try {
      set({ history: await api.getHistory() });
    } catch {
      // Ignore transient refresh errors.
    }
  },

  refreshShell: async () => {
    try {
      set({ shell: await api.windowsShellStatus() });
    } catch {
      // Windows integration is unavailable on other systems.
    }
  },

  addEntries: async (bucket, paths) => {
    const clean = paths.map((p) => p.trim()).filter(Boolean);
    if (clean.length === 0) return 0;
    try {
      const found = await api.inspectPaths(clean);
      let added = 0;
      set((state) => {
        const existing = bucket === "top" ? state.topFiles : state.toolFiles[bucket];
        const seen = new Set(existing.map((f) => f.path.toLowerCase()));
        const next = [...existing];
        for (const e of found) {
          const key = e.path.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          next.push(e);
          added += 1;
        }
        return bucket === "top" ? { topFiles: next } : { toolFiles: { ...state.toolFiles, [bucket]: next } };
      });
      return added;
    } catch (e) {
      get().say("error", `FilePool could not read the files you chose: ${errorText(e)}`);
      return 0;
    }
  },

  removeFile: (bucket, path) =>
    set((state) =>
      bucket === "top"
        ? { topFiles: state.topFiles.filter((f) => f.path !== path) }
        : { toolFiles: { ...state.toolFiles, [bucket]: state.toolFiles[bucket].filter((f) => f.path !== path) } },
    ),

  clearFiles: (bucket) =>
    set((state) => (bucket === "top" ? { topFiles: [] } : { toolFiles: { ...state.toolFiles, [bucket]: [] } })),

  moveTopToTool: (tool) => {
    const { topFiles, toolFiles } = get();
    if (topFiles.length === 0) {
      set({ screen: { kind: "tool", tool } });
      return;
    }
    const seen = new Set(toolFiles[tool].map((f) => f.path.toLowerCase()));
    const merged = [...toolFiles[tool]];
    for (const f of topFiles) {
      const key = f.path.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(f);
    }
    set({ toolFiles: { ...toolFiles, [tool]: merged }, topFiles: [], screen: { kind: "tool", tool }, message: null });
  },

  dropPaths: async (paths) => {
    if (paths.length === 0) return;
    const { screen } = get();
    const bucket: FileBucket = screen.kind === "tool" ? screen.tool : "top";
    const added = await get().addEntries(bucket, paths);
    if (added > 0) {
      get().say("info", bucket === "top" ? `${added} file(s) added.` : `${added} file(s) added to ${TOOL_NAMES[bucket]}.`);
    }
  },

  handleCli: async () => {
    let actions;
    try {
      actions = await api.takeCliActions();
    } catch {
      return;
    }
    if (actions.length === 0) return;
    let wanted: TaskId | null = null;
    for (const a of actions) {
      if (a.paths.length > 0) await get().addEntries("top", a.paths);
      if (!wanted) wanted = actionTask(a.action);
    }
    if (wanted) {
      set({ screen: { kind: "home" }, pendingTask: wanted, message: null });
    } else {
      set({ screen: { kind: "home" }, message: null });
    }
  },

  navigate: (screen) => set({ screen, message: null }),
  clearPendingTask: () => set({ pendingTask: null }),
  setArchiveView: (v) => set({ archiveView: v }),
  say: (kind, text) => set({ message: { kind, text } }),
  clearMessage: () => set({ message: null }),
  openSettings: (section) => set({ settingsOpen: true, settingsSection: section ?? get().settingsSection }),
  closeSettings: () => set({ settingsOpen: false, previewSettings: null }),

  runJob: async (request, origin) => get().runJobs([request], origin),

  runJobs: async (requests, origin) => {
    try {
      const ids: string[] = [];
      const lastRuns: Record<string, LastRun> = {};
      for (const request of requests) {
        const got = await api.enqueueJobs(request);
        ids.push(...got);
        const last: LastRun = { operation: request.operation, output_dir: request.output_dir, overwrite: request.overwrite };
        for (const input of request.inputs) lastRuns[input.toLowerCase()] = last;
      }
      stopRunTimer();
      set({
        run: {
          origin,
          stage: "working",
          activeIds: ids,
          liveTasks: [],
          resultTasks: [],
          lastRuns,
        },
      });
      const tick = async () => {
        const current = get().run;
        if (!current || current.stage !== "working") return;
        try {
          const queue = await api.getQueue();
          const mine = queue.filter((t) => current.activeIds.includes(t.id));
          const still = get().run;
          if (!still || still.activeIds !== current.activeIds || still.stage !== "working") return;
          const allDone =
            mine.length === current.activeIds.length &&
            mine.every((t) => ["done", "failed", "cancelled"].includes(t.status));
          if (allDone) {
            stopRunTimer();
            set({ run: { ...still, stage: "done", liveTasks: mine, resultTasks: mine } });
            void get().refreshQueue();
            void get().refreshHistory();
          } else {
            set({ run: { ...still, liveTasks: mine } });
          }
        } catch {
          // Try again on the next tick.
        }
      };
      void tick();
      runTimer = window.setInterval(() => void tick(), 400);
      return null;
    } catch (e) {
      return errorText(e);
    }
  },

  cancelRun: async () => {
    const run = get().run;
    if (!run) return;
    for (const id of run.activeIds) {
      try {
        await api.cancelTask(id);
      } catch {
        // The task may already be finished.
      }
    }
  },

  retryInput: async (input) => {
    const run = get().run;
    if (!run) return null;
    const last = run.lastRuns[input.toLowerCase()] ?? Object.values(run.lastRuns)[0];
    if (!last) return null;
    if (last.operation.type === "archive_extract") {
      // A locked archive may need the password again.
      set({ run: null, screen: run.origin.kind === "task" ? { kind: "task", task: "archive" } : { kind: "tool", tool: "archive" } });
      return null;
    }
    const request: JobRequest = {
      id: makeId(),
      operation: last.operation,
      inputs: [input],
      output_dir: last.output_dir,
      overwrite: last.overwrite,
    };
    return get().runJob(request, run.origin);
  },

  clearRun: () => {
    stopRunTimer();
    set({ run: null });
  },

  doMoreFiles: () => {
    stopRunTimer();
    set({ run: null, topFiles: [], screen: { kind: "home" }, message: null });
  },
}));
