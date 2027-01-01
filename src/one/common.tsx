// Shared small pieces for the one-window UI: notices, file rows, choice cards, fields.
import type { ReactNode } from "react";
import {
  AlertTriangle,
  Archive,
  Check,
  File as FileIcon,
  FolderOpen,
  Image as ImageIcon,
  Music,
  Play,
  Plus,
  X,
} from "lucide-react";
import type { FileEntry, FileKind } from "../api/types";
import { formatBytes } from "../utils";
import { pickFolder } from "./pickers";

export function fileKindIcon(kind: FileKind, size = 18) {
  switch (kind) {
    case "image":
      return <ImageIcon size={size} />;
    case "video":
      return <Play size={size} />;
    case "audio":
      return <Music size={size} />;
    case "archive":
      return <Archive size={size} />;
    default:
      return <FileIcon size={size} />;
  }
}

export function Notice({
  kind = "warning",
  icon,
  title,
  children,
  actions,
}: {
  kind?: "warning" | "error" | "info" | "success";
  icon?: ReactNode;
  title?: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  const fallback = kind === "success" ? <Check size={20} /> : <AlertTriangle size={20} />;
  return (
    <div className={`fp-notice fp-notice-${kind}`} role={kind === "error" || kind === "warning" ? "alert" : "status"}>
      <span className="fp-notice-ic">{icon ?? fallback}</span>
      <div className="fp-notice-body">
        {title && <strong className="fp-notice-title">{title}</strong>}
        {children && <div className="fp-notice-text">{children}</div>}
        {actions && <div className="fp-notice-actions">{actions}</div>}
      </div>
    </div>
  );
}

/** One file row: icon, name, size, extra content on the right, remove button. */
export function FileRow({
  entry,
  onRemove,
  children,
  dim,
  failed,
}: {
  entry: FileEntry;
  onRemove?: () => void;
  children?: ReactNode;
  dim?: boolean;
  failed?: boolean;
}) {
  return (
    <div className={`fp-row${dim ? " fp-row-dim" : ""}${failed ? " fp-row-failed" : ""}`}>
      <span className="fp-row-ic">{fileKindIcon(entry.kind)}</span>
      <div className="fp-row-text">
        <span className="fp-row-name" title={entry.path}>
          {entry.name}
        </span>
        <span className="fp-row-meta">{entry.is_dir ? "Folder" : formatBytes(entry.size)}</span>
      </div>
      {children && <div className="fp-row-extra">{children}</div>}
      {onRemove && (
        <button className="fp-x" onClick={onRemove} aria-label={`Remove ${entry.name}`} title="Remove from list">
          <X size={14} />
        </button>
      )}
    </div>
  );
}

/** A panel with a file list, used inside the tool screens. */
export function FileListPanel({
  entries,
  onRemove,
  children,
  emptyText,
  emptyIcon,
  emptyAction,
  footer,
}: {
  entries: FileEntry[];
  onRemove?: (path: string) => void;
  children?: (entry: FileEntry) => ReactNode;
  emptyText?: string;
  emptyIcon?: ReactNode;
  emptyAction?: ReactNode;
  footer?: ReactNode;
}) {
  if (entries.length === 0) {
    return (
      <div className="fp-panel fp-empty">
        <span className="fp-empty-ic">{emptyIcon}</span>
        <p className="fp-empty-text">{emptyText ?? "No files yet."}</p>
        {emptyAction}
      </div>
    );
  }
  return (
    <div className="fp-panel fp-panel-flush">
      <div className="fp-list">
        {entries.map((e) => (
          <FileRow key={e.path} entry={e} onRemove={onRemove ? () => onRemove(e.path) : undefined}>
            {children?.(e)}
          </FileRow>
        ))}
      </div>
      {footer}
    </div>
  );
}

/** A file tray strip for the main page and task screens. */
export function Tray({
  entries,
  onRemove,
  onAdd,
  addLabel = "Add files",
  onClear,
  extraActions,
}: {
  entries: FileEntry[];
  onRemove?: (path: string) => void;
  onAdd?: () => void;
  addLabel?: string;
  onClear?: () => void;
  extraActions?: ReactNode;
}) {
  return (
    <div className="fp-tray" aria-label="Your files">
      <span className="fp-meta">YOUR FILES</span>
      <div className="fp-chips">
        {entries.map((e) => (
          <span className="fp-chip" key={e.path} title={e.path}>
            {fileKindIcon(e.kind, 15)}
            <span className="fp-chip-name">{e.name}</span>
            <span className="fp-chip-size">{e.is_dir ? "Folder" : formatBytes(e.size)}</span>
            {onRemove && (
              <button className="fp-chip-x" aria-label={`Remove ${e.name}`} onClick={() => onRemove(e.path)}>
                <X size={13} />
              </button>
            )}
          </span>
        ))}
      </div>
      <div className="fp-tray-actions">
        {extraActions}
        {onClear && entries.length > 0 && (
          <button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={onClear}>
            Clear
          </button>
        )}
        {onAdd && (
          <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={onAdd}>
            <Plus size={15} /> {addLabel}
          </button>
        )}
      </div>
    </div>
  );
}

/** Picked or unpicked choice card (plain result, preset, mode, format). */
export function Choice({
  picked,
  title,
  hint,
  desc,
  onClick,
  disabled,
}: {
  picked: boolean;
  title: string;
  hint?: string;
  desc?: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`fp-choice${picked ? " fp-choice-picked" : ""}`}
      aria-pressed={picked}
      onClick={onClick}
      disabled={disabled}
    >
      <span className="fp-choice-text">
        <span className="fp-choice-title">{title}</span>
        {hint && <span className="fp-choice-hint">{hint}</span>}
        {desc && <span className="fp-choice-desc">{desc}</span>}
      </span>
      {picked && (
        <span className="fp-choice-check">
          <Check size={16} />
        </span>
      )}
    </button>
  );
}

/** Output folder field with a Browse button. */
export function OutputFolderField({
  value,
  onChange,
  label = "Output folder",
  hint = "Empty = next to your old file.",
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  hint?: string;
}) {
  return (
    <div className="fp-field fp-grow">
      <label className="fp-label">{label}</label>
      <div className="fp-inline">
        <input
          className="fp-input fp-grow"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Same folder as the original file"
          title={value}
        />
        <button
          type="button"
          className="fp-btn fp-btn-secondary fp-btn-sm"
          onClick={async () => {
            const dir = await pickFolder("Choose output folder");
            if (dir) onChange(dir);
          }}
        >
          <FolderOpen size={15} /> Browse
        </button>
        {value && (
          <button type="button" className="fp-btn fp-btn-ghost fp-btn-sm" onClick={() => onChange("")} title="Use the original file folder">
            Clear
          </button>
        )}
      </div>
      {hint && <span className="fp-help">{hint}</span>}
    </div>
  );
}

/** Small section caption with a hairline rule. */
export function CaptionRule({ children }: { children: ReactNode }) {
  return (
    <div className="fp-caption-rule">
      <span className="fp-meta">{children}</span>
      <span className="fp-rule" />
    </div>
  );
}
