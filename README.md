# FilePool
[![Listed on Rustyard](https://rustyard.store/badge.svg)](https://rustyard.store/apps/filepool/)

FilePool is a lightweight, fully offline file utility for Windows. It converts, optimizes,
enhances/expands and archives files on your computer. It has no cloud features, no accounts, no
telemetry, no ads and no background service.

Built with Tauri 2 (Rust backend) + React 19 + TypeScript. The UI runs in the Windows WebView2
runtime and talks only to the local Rust backend. There is no Electron and no separate web server.

## One window

- **Main page**: drop files on the drop card, or click Add files. Then pick one of four tasks:
  Convert, Make smaller, Improve quality, or Zip / Unzip. Every tool and Settings are one click
  away under All tools.
- **Task screens**: pick a format for each file, or set one format for all files. "All options"
  shows every control for the task. New files go next to the originals; originals are never touched.
- **Done screen**: shows each result with its new size, with Show file and Do more files.
- **Tools**: Converter, Optimizer, Enhancer, Archive Manager (Create, Extract, Browse and test),
  Queue and History.
- **Settings**: shown as a dialog over the window, with 14 sections: General, Appearance, Themes,
  Typography, File Handling, Conversion, Compression, Enhancement, Archive Management, Processing
  Engine, Windows Integration, Privacy & Security, Storage & Temporary Files, About.
- **Quick launch**: when you right-click a file and pick a FilePool action, the window
  opens small and cannot be maximized, shows the chosen task, and closes without saving
  its size.
- **Theme button**: the header has one Theme button. It switches the theme, the light or dark
  look, and opens the theme editor.

## What it replaces

FilePool replaces parts of these Windows apps and websites. It is not a full copy of any of them.

| It replaces | What FilePool does | What it does not do |
| --- | --- | --- |
| 7-Zip, WinRAR | Creates and extracts ZIP and 7z (AES-256). Extracts RAR, TAR, GZ, BZ2 and XZ. | No RAR creation, recovery records or self-extracting archives. |
| CloudConvert, Convertio, Zamzar, FreeConvert | Converts images, PDF, text, spreadsheets, audio and video, and Office files, all offline. | Audio and video need FFmpeg. Office and e-book conversions need LibreOffice. No OCR. |
| iLovePDF, Smallpdf | Converts text, images and Office files to PDF. Recompresses PDF and removes metadata. | No merge, split, rotate, e-sign, OCR or page editing. |
| TinyPNG, Squoosh | Compresses JPEG and PNG images on this PC. Converts and resizes images. | No WebP writing. No new AI detail on resize. |
| IrfanView, PDFgear | Batch converts, resizes and compresses images and PDF files. | No image viewing, drawing tools, plugins or PDF page editing. |

## Tools

| Tool | What it does |
| --- | --- |
| Converter | Converts images, PDF, text, spreadsheets, audio/video (FFmpeg) and Office/e-books (LibreOffice). |
| Optimizer | Compresses images (real re-encode/PNG optimization), PDF (metadata removal + stream recompression), audio/video (FFmpeg). Fails honestly when a file cannot get smaller. |
| Enhancer | Real image upscaling (Lanczos/Bicubic/Bilinear/Nearest), video/audio re-encode, size target mode with real data or clearly labelled padding (`FILEPOOL-ARTIFICIAL-PADDING-BEGIN`). |
| Archive Manager | Create and extract ZIP (AES-256), 7z (AES-256), extract RAR, TAR, GZ, BZ2, XZ. Safety limits and path checks. |
| Queue | Pause/resume, cancel, retry, remove, clear finished. Concurrency follows the CPU mode. |
| History | Local list of past tasks. Search, filter, export to CSV. |

## Themes

20 built-in themes: Midnight, Paper, AMOLED, Graphite, Obsidian, Arctic, Nord, Dracula, Catppuccin,
Tokyo Night, Solarized, Gruvbox, Monokai, Rosé Pine, Craft, Ocean, Forest, Sunset, Lavender, Mint.
Each has a dark and a light palette. The custom theme editor has a color picker and hex inputs, live
preview, save, duplicate, rename, delete, import and export.

## External tools

- FilePool does not ship FFmpeg, FFprobe, 7-Zip or LibreOffice. Install them yourself or point to
  them in Settings > Processing Engine. FilePool finds them in a `tools` folder next to
  `filepool.exe`, on PATH, in standard install folders, and through `FILEPOOL_FFMPEG`,
  `FILEPOOL_FFPROBE`, `FILEPOOL_7Z` and `FILEPOOL_SOFFICE`.
- FFmpeg and FFprobe are needed for audio and video work. Install with
  `winget install Gyan.FFmpeg`.
- 7-Zip is optional: RAR extraction uses the built-in reader when 7-Zip is not found.
- LibreOffice is needed for Word, Excel, PowerPoint and e-book conversions. Install with
  `winget install TheDocumentFoundation.LibreOffice`, or use the download button in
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
cargo test --manifest-path src-tauri/Cargo.toml --lib --locked   # backend unit tests
npx tauri build -- --locked # release exe + NSIS installer with the locked crates
```

Build output:

- `target/release/filepool.exe`
- `target/release/bundle/nsis/FilePool_0.5.0_x64-setup.exe`
- Portable zip (made from the release exe): `dist-portable/FilePool-0.5.0-portable.zip`

Pushing a `v*` tag runs `.github/workflows/release.yml`. It builds the installer with
`cargo build --locked`, writes a SHA-256 checksum, attests the files with GitHub build
provenance, and publishes the GitHub release.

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

Command line flags: `--help`, `--version`, `--convert`, `--optimize`, `--enhance`,
`--archive-create`, `--archive-extract`, `--test-archive`, `--open`, `--unregister-shell`.
`--help` and `--version` print and exit at once, with no window and no file writes. Each action
flag takes one or more file/folder paths.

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
