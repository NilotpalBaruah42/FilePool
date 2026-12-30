// Types shared with the Rust backend. Field names match the serde JSON exactly (snake_case).

export type WorkspaceId =
  | "dashboard"
  | "converter"
  | "optimizer"
  | "enhancer"
  | "archive"
  | "queue"
  | "history"
  | "settings";

export type FileKind =
  | "image"
  | "audio"
  | "video"
  | "pdf"
  | "document"
  | "spreadsheet"
  | "presentation"
  | "ebook"
  | "archive"
  | "other";

export interface FileEntry {
  path: string;
  name: string;
  size: number;
  ext: string;
  kind: FileKind;
  is_dir: boolean;
  exists: boolean;
}

export interface Palette {
  bg: string;
  sidebar: string;
  panel: string;
  elevated: string;
  border: string;
  text: string;
  text_secondary: string;
  accent: string;
  accent_text: string;
  success: string;
  warning: string;
  error: string;
  button: string;
  button_text: string;
  selection: string;
}

export interface Theme {
  id: string;
  name: string;
  dark: Palette;
  light: Palette;
}

export interface GeneralSettings {
  default_workspace: WorkspaceId;
  remember_recent: boolean;
  recent_limit: number;
}
export interface AppearanceSettings {
  theme_id: string;
  theme_variant: "dark" | "light";
  density: "compact" | "comfortable" | "spacious";
  icon_size: "small" | "medium" | "large";
  corner_style: "rounded" | "square";
  corner_radius: number;
  border_width: number;
  shadow_intensity: number;
  animations: boolean;
  reduced_motion: boolean;
  background_image: string;
  background_opacity: number;
}
export interface LayoutSettings {
  sidebar_collapsed: boolean;
  sidebar_hidden: boolean;
  sidebar_width: number;
  nav_order: WorkspaceId[];
  show_preview_panel: boolean;
}
export interface TypographySettings {
  font_family: string;
  font_size: number;
  font_weight: number;
  ui_scale: number;
  mono_font_family: string;
  mono_font_size: number;
}
export interface FileHandlingSettings {
  default_output_dir: string;
  overwrite_existing: boolean;
}
export interface ConversionSettings {
  image_quality: number;
  audio_bitrate_kbps: number;
  video_crf: number;
  audio_format: string;
  video_format: string;
  image_format: string;
  document_format: string;
}
export interface CompressionSettings {
  preset: string;
  image_quality: number;
  pdf_remove_metadata: boolean;
  audio_bitrate_kbps: number;
  video_crf: number;
}
export interface EnhancementSettings {
  mode: string;
  scale_percent: number;
  filter: string;
  image_quality: number;
  target_size_mb: number;
  audio_bitrate_kbps: number;
  video_crf: number;
}
export interface ArchiveSettings {
  default_format: string;
  compression_level: number;
  extract_mode: string;
  overwrite: boolean;
  max_entries: number;
  max_total_mb: number;
  max_ratio: number;
  max_depth: number;
}
export interface ProcessingSettings {
  cpu_mode: string;
  custom_threads: number;
  keep_history: boolean;
  history_limit: number;
}
export interface WindowsSettings {
  enabled: boolean;
  convert: boolean;
  optimize: boolean;
  enhance: boolean;
  create_archive: boolean;
  extract_archive: boolean;
  open_with: boolean;
}
export interface PrivacySettings {
  cleanup_temp_on_start: boolean;
  clear_temp_after_task: boolean;
}
export interface StorageSettings {
  temp_dir: string;
}
export interface EngineSettings {
  ffmpeg_path: string;
  soffice_path: string;
  sevenzip_path: string;
}
export interface WindowSettings {
  width: number;
  height: number;
  x: number | null;
  y: number | null;
  maximized: boolean;
}
export interface WorkspaceSettings {
  archive: { columns: string[]; icon_size: string };
  converter: { layout: string; output_dir: string; naming_suffix: string };
  optimizer: { show_advanced: boolean };
  queue: { detailed_view: boolean; columns: string[] };
  dashboard: { widgets: string[]; recent_files_visible: boolean; statistics_visible: boolean };
}
export interface Settings {
  schema_version: number;
  general: GeneralSettings;
  appearance: AppearanceSettings;
  layout: LayoutSettings;
  typography: TypographySettings;
  file_handling: FileHandlingSettings;
  conversion: ConversionSettings;
  compression: CompressionSettings;
  enhancement: EnhancementSettings;
  archive: ArchiveSettings;
  processing: ProcessingSettings;
  windows: WindowsSettings;
  privacy: PrivacySettings;
  storage: StorageSettings;
  engines: EngineSettings;
  custom_themes: Theme[];
  window: WindowSettings;
  workspaces: WorkspaceSettings;
}

export interface DependencyInfo {
  id: string;
  name: string;
  found: boolean;
  functional: boolean;
  path: string | null;
  version: string | null;
  source: string | null;
  detail: string;
  needed_for: string;
  install_hint: string;
  download_url: string;
}

export interface EngineInfo {
  ffmpeg_available: boolean;
  ffmpeg_version: string | null;
  ffmpeg_path: string | null;
  ffprobe_available: boolean;
  ffprobe_path: string | null;
  libreoffice_available: boolean;
  libreoffice_path: string | null;
  libreoffice_version: string | null;
  sevenzip_available: boolean;
  sevenzip_path: string | null;
  sevenzip_version: string | null;
  /** Microsoft Office apps found (for example "Word"). Not used for conversion. */
  ms_office_apps: string[];
  dependencies: DependencyInfo[];
}

export interface Capabilities {
  engines: EngineInfo;
  conversions: Record<string, string[]>;
  optimize_kinds: string[];
  enhance_kinds: string[];
  padding_supported: boolean;
  archive_create_formats: string[];
  archive_extract_formats: string[];
  image_encode_targets: string[];
  audio_targets: string[];
  video_targets: string[];
}

export interface AppInfo {
  name: string;
  version: string;
  app_dir: string;
  config_path: string;
  temp_dir: string;
  portable: boolean;
  history_path: string;
  recent_path: string;
}

export interface TaskItem {
  id: string;
  title: string;
  kind: string;
  operation_label: string;
  inputs: string[];
  status: "queued" | "running" | "done" | "failed" | "cancelled" | string;
  progress: number;
  message: string;
  error: string | null;
  outputs: string[];
  result_message: string | null;
  bytes_in: number;
  bytes_out: number;
  created_at: number;
  started_at: number | null;
  finished_at: number | null;
  attempts: number;
  can_retry: boolean;
}

export interface HistoryRecord {
  id: string;
  title: string;
  operation: string;
  label: string;
  inputs: string[];
  outputs: string[];
  status: string;
  error: string | null;
  message: string | null;
  started_at: number;
  finished_at: number;
  bytes_in: number;
  bytes_out: number;
}

export interface RecentFile {
  path: string;
  name: string;
  size: number;
  kind: FileKind;
  used_at: number;
}

export interface ArchiveEntryInfo {
  name: string;
  size: number;
  compressed_size: number;
  is_dir: boolean;
  encrypted: boolean;
}

export interface ArchiveInfo {
  path: string;
  format: string;
  entries: ArchiveEntryInfo[];
  entry_count: number;
  total_size: number;
  total_compressed: number;
  encrypted: boolean;
  truncated: boolean;
}

export interface ShellStatus {
  installed: boolean;
  verb_count: number;
}

export interface CliAction {
  action: string;
  paths: string[];
}

export interface Toast {
  id: number;
  kind: "info" | "success" | "error" | "warning";
  text: string;
}

// ---------------------------------------------------------------------------
// Operations (serde internally tagged enum)
// ---------------------------------------------------------------------------

export interface OptimizeParams {
  preset: string;
  image_quality?: number | null;
  image_scale_percent?: number | null;
  audio_bitrate_kbps?: number | null;
  video_crf?: number | null;
  video_preset?: string | null;
  video_max_height?: number | null;
  video_max_fps?: number | null;
  pdf_remove_metadata?: boolean | null;
}

export interface EnhanceParams {
  mode: string;
  scale_percent?: number | null;
  filter?: string | null;
  image_quality?: number | null;
  target_bytes?: number | null;
  video_crf?: number | null;
  video_fps?: number | null;
  audio_bitrate_kbps?: number | null;
}

export interface ArchiveCreateParams {
  format: string;
  password?: string | null;
  level?: number | null;
  archive_name?: string | null;
}

export interface ArchiveLimits {
  max_entries: number;
  max_total_bytes: number;
  max_ratio: number;
  max_depth: number;
  max_memory_kb: number;
}

export interface ArchiveExtractParams {
  password?: string | null;
  destination?: string | null;
  subfolder: boolean;
  limits: ArchiveLimits;
}

export interface ArchiveTestParams {
  password?: string | null;
}

export type Operation =
  | ({ type: "convert"; target: string } & Record<string, unknown>)
  | ({ type: "optimize" } & OptimizeParams)
  | ({ type: "enhance" } & EnhanceParams)
  | ({ type: "archive_create" } & ArchiveCreateParams)
  | ({ type: "archive_extract" } & ArchiveExtractParams)
  | ({ type: "archive_test" } & ArchiveTestParams);

export interface JobRequest {
  id: string;
  operation: Operation;
  inputs: string[];
  output_dir: string | null;
  overwrite: boolean;
  title?: string | null;
}

export const WORKSPACES: { id: WorkspaceId; label: string }[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "converter", label: "File Converter" },
  { id: "optimizer", label: "File Optimizer" },
  { id: "enhancer", label: "Enhance / Expand" },
  { id: "archive", label: "Archive Manager" },
  { id: "queue", label: "Processing Queue" },
  { id: "history", label: "Processing History" },
  { id: "settings", label: "Settings" },
];

export const IMAGE_EXTS = ["png", "jpg", "jpeg", "webp", "bmp", "tif", "tiff", "gif", "ico"];
export const AUDIO_EXTS = ["mp3", "wav", "flac", "ogg", "aac", "m4a"];
export const VIDEO_EXTS = ["mp4", "mkv", "mov", "avi", "webm"];
export const ARCHIVE_EXTS = ["zip", "7z", "rar", "tar", "gz", "tgz", "bz2", "tbz", "tbz2", "xz", "txz"];

export const DEFAULT_ARCHIVE_LIMITS: ArchiveLimits = {
  max_entries: 100000,
  max_total_bytes: 20 * 1024 * 1024 * 1024,
  max_ratio: 1000,
  max_depth: 32,
  max_memory_kb: 512 * 1024,
};
