# FilePool

FilePool is a lightweight, fully offline file utility for Windows. It converts, optimizes,
enhances/expands and archives files on your computer. It has no cloud features, no accounts, no
telemetry, no ads and no background service.

Built with Tauri 2 (Rust backend) + React 19 + TypeScript. The UI runs in the Windows WebView2
runtime and talks only to the local Rust backend. There is no Electron and no separate web server.

## Views

- **Simple view** (default): a small, friendly screen with a drop zone, four task tiles
  (Convert, Optimize, Enhance, Archive) and a Done screen. A theme picker in the header
  offers 20 themes in Dark and Light modes.
- **Advanced view**: the full workspace set (Dashboard, Converter, Optimizer, Enhancer,
  Archive Manager, Queue, History, Settings). Open it from the Simple view; the window
  converts in place with a smooth animation. Use "Back to simple" to return.
- **Quick launch**: when you right-click a file and pick a FilePool action, the window
  opens small and cannot be maximized, shows the chosen task, and closes without saving
  its size.

## Workspaces

| Workspace | What it does |
| --- | --- |
| Dashboard | Quick actions, drop zone, recent files and operations, statistics, engine status. |
| File Converter | Converts images, PDF, text, spreadsheets, audio/video (FFmpeg) and Office/e-books (LibreOffice). |
| File Optimizer | Compresses images (real re-encode/PNG optimization), PDF (metadata removal + stream recompression), audio/video (FFmpeg). Fails honestly when a file cannot get smaller. |
| Enhance / Expand | Real image upscaling (Lanczos/Bicubic/Bilinear/Nearest), video/audio re-encode, Size Target mode with real data or clearly labelled padding (`FILEPOOL-ARTIFICIAL-PADDING-BEGIN`). |
| Archive Manager | Create and extract ZIP (AES-256), 7z (AES-256), extract RAR, TAR, GZ, BZ2, XZ. Safety limits and path checks. |
| Processing Queue | Pause/resume, cancel, retry, remove, clear finished. Concurrency follows the CPU mode. |
| Processing History | Local list of past tasks. Export to JSON. |
| Settings | 15 sections: General, Appearance, Themes, Layout, Typography, File Handling, Conversion, Compression, Enhancement, Archive Management, Processing Engine, Windows Integration, Privacy & Security, Storage & Temporary Files, About. |

## Themes

20 built-in themes: Midnight, Paper, AMOLED, Graphite, Obsidian, Arctic, Nord, Dracula, Catppuccin,
Tokyo Night, Solarized, Gruvbox, Monokai, Rosé Pine, Craft, Ocean, Forest, Sunset, Lavender, Mint.
Each has a dark and a light palette. The custom theme editor has a color picker and hex inputs, live
preview, save, duplicate, rename, delete, import and export.

## External tools

- FFmpeg 6.1.1, FFprobe 6.1.1 and 7-Zip 23.01 are bundled in the `tools` folder of the installer and
  the portable package. Audio, video and RAR extraction work without any extra install.
- LibreOffice is not bundled. FilePool finds it automatically (Settings path, `FILEPOOL_SOFFICE`,
  PATH, Program Files, Program Files (x86), LOCALAPPDATA) and tells you exactly how to install it
  when it is missing: `winget install TheDocumentFoundation.LibreOffice`, or a download button in
  Settings > Processing Engine.
- Run `filepool.exe --diagnostics` to print where every tool was found (JSON, no window opens).
- See `docs/ENGINE_AUDIT_REPORT.md` for the tested conversion matrix.

## Offline behavior

- No cloud, no accounts, no telemetry, no analytics, no AI, no ads.
- No runtime downloads and no network calls from the application.
- Core features use native Rust libraries only.
- Optional engines (FFmpeg for audio/video, LibreOffice for Office/e-book formats) are found only
  if you install them. They are never bundled. They start only for a task that needs them.
- When an engine is missing, its formats are hidden (the backend reports its capabilities).

## Build requirements (Windows)

- Node.js 20+ and npm
- Rust 1.92+ (MSVC toolchain) and the Visual Studio C++ build tools
- WebView2 runtime (already on Windows 10/11)
- The Tauri CLI is installed as a dev dependency (`npx tauri`)

## Commands

```bash
npm install                 # install frontend dependencies
npm run dev                 # Vite dev server on http://127.0.0.1:1420
npx tauri dev               # run the desktop app in development
npm run build               # TypeScript check + production frontend build to dist/
npm test                    # frontend unit tests (vitest)
cargo test --manifest-path src-tauri/Cargo.toml --lib   # backend unit tests
npx tauri build             # release exe + NSIS installer
```

Build output:

- `src-tauri/target/release/filepool.exe`
- `src-tauri/target/release/bundle/nsis/FilePool_0.4.0_x64-setup.exe`
- Portable zip (made from the release exe): `dist-portable/FilePool-0.4.0-portable.zip`

## Portable use

Copy `filepool.exe` to any folder and create an empty file `portable.txt` next to it (or set the
environment variable `FILEPOOL_PORTABLE=1`). In portable mode all data (settings.json, history.json,
recent.json, temp/) is stored in a `data` folder next to the exe.

Other environment variables:

- `FILEPOOL_DATA_DIR` - explicit data folder (overrides portable and default).
- `FILEPOOL_FFMPEG` - path to `ffmpeg.exe` (overrides auto-detection).
- `FILEPOOL_SOFFICE` - path to `soffice.exe` (overrides auto-detection).

Default data folder: `%APPDATA%\FilePool`.

## Explorer context menu

FilePool can add its actions to the Windows Explorer right-click menu:

- Convert, Compress/Optimize, Enhance/Expand (by file type)
- Add to FilePool archive (folders and folder background)
- Extract with FilePool (archives)
- Open with FilePool

All entries live under `HKEY_CURRENT_USER\Software\Classes` (per-user, no admin rights needed).
Per-file entries use `SystemFileAssociations\.<ext>\shell\FilePool.<Verb>` and ask Explorer for
multi-selection support. Several paths are passed on the command line and forwarded to the running
instance (single-instance mode).

You can turn this on in Settings > Windows Integration, or click "Register now". The NSIS
uninstaller removes all FilePool entries by running `filepool.exe --unregister-shell`.

Command line flags: `--convert`, `--optimize`, `--enhance`, `--archive-create`,
`--archive-extract`, `--test-archive`, `--open`, `--unregister-shell`. Each action flag takes one or
more file/folder paths.

## Safety

- Originals are never overwritten. Outputs get a new name when a file with the same name exists
  (unless "Overwrite existing output files" is on and the path is not an input file).
- No fake processing. If a task cannot do what it claims (for example optimization cannot reduce
  size), it fails with the real numbers.
- Archive extraction blocks path traversal (`..`), absolute paths, drive letters, UNC paths, Windows
  device names, alternate data streams, symbolic links and hard links. It enforces entry count,
  total size, compression ratio and folder depth limits, checks free disk space, and reports
  corrupted archives.
- Passwords are passed directly to the engines. They are never stored in settings, history, logs or
  other processes' command lines.
- Temporary files are cleaned at start (optional) and can be cleared at any time.

## Known limits

- RAR creation is not supported (extraction only).
- WebP writing is not supported (decoding works). Animated GIF/WebP re-encoding is not supported.
- PDF optimization removes metadata and recompresses streams. It does not downsample embedded images.
- Enhancement uses real resampling, not AI upscaling. It does not invent detail.
- MOBI/AZW3 are not supported.
- Office and e-book conversions need LibreOffice. Audio/video need FFmpeg.

See `docs/DEPENDENCIES.md` for libraries, licenses and the dependency footprint.
See `docs/DEVELOPMENT_LOG.md` for what was verified and what was not.
