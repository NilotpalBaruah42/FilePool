// Central UI state (Zustand). All file work goes through the backend commands in api/client.
import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { api, errorText } from "./api/client";
import type {
  AppInfo,
  Capabilities,
  FileEntry,
  HistoryRecord,
  RecentFile,
  Settings,
  ShellStatus,
  TaskItem,
  Toast,
  WorkspaceId,
} from "./api/types";

export type FileWorkspace = "converter" | "optimizer" | "enhancer" | "archive";
export type ArchiveView = "create" | "extract" | "browse";

interface AppStore {
  ready: boolean;
  bootError: string | null;
  settings: Settings | null;
  previewSettings: Settings | null;
  capabilities: Capabilities | null;
  appInfo: AppInfo | null;
  shell: ShellStatus;
  workspace: WorkspaceId;
  queue: TaskItem[];
  history: HistoryRecord[];
  recent: RecentFile[];
  files: Record<FileWorkspace, FileEntry[]>;
  archiveView: ArchiveView;
  dragActive: boolean;
  toasts: Toast[];

  init: () => Promise<void>;
  bootstrap: () => Promise<void>;
  setPreview: (s: Settings | null) => void;
  saveSettings: (next: Settings) => Promise<boolean>;
  reloadSettings: () => Promise<void>;
  setWorkspace: (w: WorkspaceId) => void;
  refreshCapabilities: () => Promise<void>;
  refreshQueue: () => Promise<void>;
  refreshHistory: () => Promise<void>;
  refreshRecent: () => Promise<void>;
  refreshShell: () => Promise<void>;
  addFiles: (ws: FileWorkspace, paths: string[]) => Promise<number>;
  removeFile: (ws: FileWorkspace, path: string) => void;
  clearFiles: (ws: FileWorkspace) => void;
  setArchiveView: (v: ArchiveView) => void;
  pushToast: (kind: Toast["kind"], text: string) => void;
  dismissToast: (id: number) => void;
  handleCli: () => Promise<void>;
}

let toastSeq = 0;

export const useApp = create<AppStore>((set, get) => ({
  ready: false,
  bootError: null,
  settings: null,
  previewSettings: null,
  capabilities: null,
  appInfo: null,
  shell: { installed: false, verb_count: 0 },
  workspace: "dashboard",
  queue: [],
  history: [],
  recent: [],
  files: { converter: [], optimizer: [], enhancer: [], archive: [] },
  archiveView: "create",
  dragActive: false,
  toasts: [],

  init: async () => {
    try {
      await listen("queue://update", () => {
        void get().refreshQueue();
      });
      await listen("history://update", () => {
        void get().refreshHistory();
        void get().refreshRecent();
      });
      await listen("cli://action", () => {
        void get().handleCli();
      });
      await getCurrentWebview().onDragDropEvent((event) => {
        const p = event.payload;
        if (p.type === "enter" || p.type === "over") {
          if (!get().dragActive) set({ dragActive: true });
        } else if (p.type === "leave") {
          set({ dragActive: false });
        } else if (p.type === "drop") {
          set({ dragActive: false });
          void handleDropped(p.paths);
        }
      });
      await get().bootstrap();
      await get().handleCli();
      set({ ready: true });
    } catch (e) {
      set({ bootError: errorText(e), ready: true });
    }
  },

  bootstrap: async () => {
    const [settings, capabilities, appInfo, queue, history, recent, shell] = await Promise.all([
      api.getSettings(),
      api.getCapabilities(),
      api.getAppInfo(),
      api.getQueue(),
      api.getHistory(),
      api.getRecent(),
      api.windowsShellStatus(),
    ]);
    set({ settings, capabilities, appInfo, queue, history, recent, shell });
  },

  setPreview: (s) => set({ previewSettings: s }),

  saveSettings: async (next) => {
    try {
      const saved = await api.saveSettings(next);
      set({ settings: saved, previewSettings: null });
      void get().refreshCapabilities();
      void get().refreshShell();
      get().pushToast("success", "Settings saved.");
      return true;
    } catch (e) {
      get().pushToast("error", `Cannot save settings: ${errorText(e)}`);
      return false;
    }
  },

  reloadSettings: async () => {
    try {
      const settings = await api.getSettings();
      set({ settings, previewSettings: null });
    } catch (e) {
      get().pushToast("error", errorText(e));
    }
  },

  setWorkspace: (w) => set({ workspace: w }),

  refreshCapabilities: async () => {
    try {
      const capabilities = await api.getCapabilities();
      set({ capabilities });
    } catch {
      // Keep the previous capability list; the next refresh will retry.
    }
  },

  refreshQueue: async () => {
    try {
      const queue = await api.getQueue();
      set({ queue });
    } catch {
      // Ignore transient refresh errors.
    }
  },

  refreshHistory: async () => {
    try {
      const history = await api.getHistory();
      set({ history });
    } catch {
      // Ignore transient refresh errors.
    }
  },

  refreshRecent: async () => {
    try {
      const recent = await api.getRecent();
      set({ recent });
    } catch {
      // Ignore transient refresh errors.
    }
  },

  refreshShell: async () => {
    try {
      const shell = await api.windowsShellStatus();
      set({ shell });
    } catch {
      // Ignore; Windows integration is unavailable on other systems.
    }
  },

  addFiles: async (ws, paths) => {
    const clean = paths.map((p) => p.trim()).filter(Boolean);
    if (clean.length === 0) return 0;
    try {
      const entries = await api.inspectPaths(clean);
      let added = 0;
      set((state) => {
        const existing = state.files[ws];
        const seen = new Set(existing.map((f) => f.path.toLowerCase()));
        const next = [...existing];
        for (const e of entries) {
          const key = e.path.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          next.push(e);
          added += 1;
        }
        return { files: { ...state.files, [ws]: next } };
      });
      return added;
    } catch (e) {
      get().pushToast("error", `Cannot read the selected files: ${errorText(e)}`);
      return 0;
    }
  },

  removeFile: (ws, path) =>
    set((state) => ({
      files: { ...state.files, [ws]: state.files[ws].filter((f) => f.path !== path) },
    })),

  clearFiles: (ws) =>
    set((state) => ({ files: { ...state.files, [ws]: [] } })),

  setArchiveView: (v) => set({ archiveView: v }),

  pushToast: (kind, text) => {
    const id = ++toastSeq;
    set((state) => ({ toasts: [...state.toasts.slice(-4), { id, kind, text }] }));
    window.setTimeout(() => {
      get().dismissToast(id);
    }, kind === "error" ? 9000 : 5000);
  },

  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),

  handleCli: async () => {
    let actions;
    try {
      actions = await api.takeCliActions();
    } catch {
      return;
    }
    for (const a of actions) {
      let ws: FileWorkspace = "converter";
      let view: ArchiveView | null = null;
      let target: WorkspaceId = "converter";
      if (a.action === "optimize") {
        ws = "optimizer";
        target = "optimizer";
      } else if (a.action === "enhance") {
        ws = "enhancer";
        target = "enhancer";
      } else if (a.action === "archive_create") {
        ws = "archive";
        target = "archive";
        view = "create";
      } else if (a.action === "archive_extract" || a.action === "archive_test") {
        ws = "archive";
        target = "archive";
        view = "extract";
      } else if (a.action === "open") {
        ws = "converter";
        target = "dashboard";
      }
      const added = await get().addFiles(ws, a.paths);
      if (view) get().setArchiveView(view);
      set({ workspace: target });
      if (added > 0) {
        get().pushToast("info", `${added} file(s) loaded from Windows.`);
      }
    }
  },
}));

async function handleDropped(paths: string[]): Promise<void> {
  const state = useApp.getState();
  let ws: FileWorkspace;
  if (state.workspace === "converter" || state.workspace === "optimizer" || state.workspace === "enhancer" || state.workspace === "archive") {
    ws = state.workspace;
  } else {
    ws = "converter";
  }
  const added = await state.addFiles(ws, paths);
  if (added > 0) {
    const labels: Record<FileWorkspace, string> = {
      converter: "File Converter",
      optimizer: "File Optimizer",
      enhancer: "Enhance / Expand",
      archive: "Archive Manager",
    };
    if (ws !== state.workspace) {
      state.setWorkspace(ws);
      state.pushToast("info", `${added} file(s) added to ${labels[ws]}.`);
    } else {
      state.pushToast("info", `${added} file(s) added.`);
    }
  }
}
