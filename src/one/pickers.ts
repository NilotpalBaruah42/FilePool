// Native file and folder pickers (local files only).
import { open, save } from "@tauri-apps/plugin-dialog";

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

export async function pickFile(title: string, extensions: string[]): Promise<string | null> {
  const result = await open({ title, multiple: false, directory: false, filters: [{ name: "Files", extensions }] });
  if (!result) return null;
  return Array.isArray(result) ? (result[0] ?? null) : result;
}

export async function pickSavePath(title: string, defaultPath: string, extensions: string[], name: string): Promise<string | null> {
  const result = await save({ title, defaultPath, filters: [{ name, extensions }] });
  return result ?? null;
}
