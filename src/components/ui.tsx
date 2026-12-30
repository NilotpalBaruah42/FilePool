// Shared small UI pieces: file table, folder pickers, labels.
import type { ReactNode } from "react";
import { FolderOpen, Trash2 } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import type { FileEntry } from "../api/types";
import { formatBytes, kindLabel } from "../utils";

export function FileTable({
  entries,
  onRemove,
  status,
}: {
  entries: FileEntry[];
  onRemove: (path: string) => void;
  status?: (entry: FileEntry) => ReactNode;
}) {
  if (entries.length === 0) return null;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Type</th>
            <th className="num">Size</th>
            {status && <th>Status</th>}
            <th />
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.path}>
              <td>
                <div className="ellipsis" title={e.path} style={{ maxWidth: 420 }}>
                  {e.name}
                </div>
              </td>
              <td>
                <span className="badge">{e.is_dir ? "Folder" : kindLabel(e.kind)}</span>
              </td>
              <td className="num">{e.is_dir ? "—" : formatBytes(e.size)}</td>
              {status && <td>{status(e)}</td>}
              <td className="num">
                <button className="icon-btn" title="Remove from list" onClick={() => onRemove(e.path)}>
                  <Trash2 size={15} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function FileCards({
  entries,
  onRemove,
  status,
}: {
  entries: FileEntry[];
  onRemove: (path: string) => void;
  status?: (entry: FileEntry) => ReactNode;
}) {
  if (entries.length === 0) return null;
  return (
    <div className="cards">
      {entries.map((e) => (
        <div className="file-card" key={e.path}>
          <div className="row-between">
            <span className="badge">{e.is_dir ? "Folder" : kindLabel(e.kind)}</span>
            <button className="icon-btn" title="Remove from list" onClick={() => onRemove(e.path)}>
              <Trash2 size={14} />
            </button>
          </div>
          <div className="ellipsis" title={e.path} style={{ fontWeight: 600, fontSize: 12.5 }}>
            {e.name}
          </div>
          <div className="row-between">
            <span className="muted small">{e.is_dir ? "Folder" : formatBytes(e.size)}</span>
            {status && <span>{status(e)}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

export async function pickFiles(title: string): Promise<string[]> {
  const result = await open({ title, multiple: true, directory: false });
  if (!result) return [];
  return Array.isArray(result) ? result : [result];
}

export async function pickFolders(title: string): Promise<string[]> {
  const result = await open({ title, multiple: true, directory: true });
  if (!result) return [];
  return Array.isArray(result) ? result : [result];
}

export async function pickFolder(title: string): Promise<string | null> {
  const result = await open({ title, multiple: false, directory: true });
  if (!result) return null;
  return Array.isArray(result) ? (result[0] ?? null) : result;
}

export function OutputDirField({
  value,
  onChange,
  label = "Output folder",
  hint,
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  hint?: string;
}) {
  return (
    <div className="field grow" style={{ minWidth: 240 }}>
      <label>{label}</label>
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <input
          className="input grow"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Same folder as the original file"
          title={value}
        />
        <button
          className="btn small"
          onClick={async () => {
            const dir = await pickFolder("Choose output folder");
            if (dir) onChange(dir);
          }}
        >
          <FolderOpen size={14} /> Browse
        </button>
        {value && (
          <button className="btn small ghost" onClick={() => onChange("")} title="Use the original file folder">
            Clear
          </button>
        )}
      </div>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}
