# FilePool development log

This file lists what was built and what was verified with real commands, and what was not verified.

## Status of verification

| Area | Check | Result |
| --- | --- | --- |
| Rust backend | `cargo check --manifest-path src-tauri/Cargo.toml` | Passes, exit 0 (14 warnings, unused code in helpers) |
| Rust backend | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | 25 passed, 0 failed |
| Frontend | `npm run build` (`tsc --noEmit` strict + `vite build`) | Passes, exit 0 |
| Frontend | `npm test` (vitest) | 15 passed, 0 failed (utils 6, themes 9) |
| Release build | `npx tauri build` (exe + NSIS installer) | See the end of this file |

## Backend unit tests (25)

- config (4): default settings, sanitize/clamp, invalid theme fallback, corrupt settings recovery.
- capabilities (1): conversion targets follow engine availability.
- util (3): safe file names, unique output names, never overwrite input.
- media (2): parsing helpers (CRF/bitrate/duration) and padding markers.
- docs (4): text/HTML/RTF to text, PDF create + extract roundtrip, CSV/XLSX/HTML conversion.
- image_ops (3): convert and optimize, upscale (dimensions checked), padding with label and exact size.
- ops (4): TXT to PDF, reject unknown conversion, never overwrite the original, ZIP roundtrip, padding job.
- queue (3): concurrency bounds per CPU mode, run + history + recent output, failure and retry.
- windows_integration (1): register/unregister of HKCU `.png` and `.zip` verbs, per-verb disabling, cleanup.

The Windows integration test writes to the real HKCU registry under `Software\Classes\SystemFileAssociations`
for `.png`/`.zip` and removes the entries at the end.

## Frontend unit tests (15)

- utils: formatBytes, base name and extension on Windows/POSIX paths, formatDuration, conversion target
  union, kind/status labels, number clamp, MB to bytes.
- themes: 14 built-in themes with unique ids, complete dark and light palettes with valid `#rrggbb`
  colors, CSS variable mapping, hex normalization, theme sanitize, unique id, JSON import, fallback
  to Midnight for unknown ids.

## Implemented features

- Tauri 2 desktop app with a single window, single-instance argument forwarding and JSON settings/history.
- 8 workspaces: Dashboard, File Converter, File Optimizer, Enhance/Expand, Archive Manager, Processing
  Queue, Processing History, Settings.
- Conversion: images (PNG/JPG/BMP/TIFF/GIF/ICO/WebP decode), PDF to TXT, TXT/HTML/RTF to PDF/TXT/HTML,
  CSV/XLSX/HTML, XLSX/XLS/ODS to CSV/XLSX/HTML; audio/video via FFmpeg; Office/e-book via LibreOffice.
- Optimization: image re-encode and PNG recompression, PDF metadata removal + stream recompression,
  audio/video via FFmpeg. No fake output: a task fails if the result is not smaller.
- Enhancement: image upscaling with 4 filters, FFmpeg re-encode, Size Target mode (real data for
  images/audio/video, labelled padding for other files, exact final size where possible).
- Archives: create ZIP (AES-256), 7z (AES-256), TAR, GZ, BZ2, XZ; extract ZIP, 7z, RAR, TAR, GZ, BZ2,
  XZ with password; list and test; safety limits; traversal, ADS, device name, symlink and hard link
  checks; disk-space check; corrupted archive detection.
- Queue: thread per running task (no idle threads), CPU modes Automatic/Low/Balanced/Maximum/Custom,
  pause/resume, cancel, retry, remove, clear finished, progress events.
- History and recent files stored locally, export history to JSON.
- Settings: 15 sections, live preview of appearance/layout/typography, export/import, reset, corrupt
  settings recovery.
- Themes: 14 built-in with dark and light palettes, custom theme editor (color picker + hex, live
  preview, save, duplicate, rename, delete, import, export), background image with opacity.
- Windows integration: HKCU context-menu verbs per file type, folder and folder-background verbs,
  enable/disable per verb, register/unregister from Settings, uninstall hook.
- Privacy: no network use, no telemetry, no stored passwords, temp cleanup on start and manual clear.
- Portable mode (`portable.txt` or `FILEPOOL_PORTABLE=1`) and environment overrides.

## Not implemented or limited

- RAR creation is not supported. RAR extraction uses the native `unrar` crate.
- WebP writing is not supported (decode only). Animated GIF/WebP re-encoding is not supported.
- PDF optimization does not downsample embedded images.
- Image enhancement is real resampling, not AI upscaling.
- Office and e-book conversions, and all audio/video operations, need FFmpeg / LibreOffice installed.
- "Clean temporary files after each task" and "Show preview panel" are stored settings; the preview
  panel is not rendered as a separate pane in this version.
- `cleanup_temp_after_task` is not yet called at task completion in the queue.

## Not verified at runtime

- The UI was not viewed or clicked through. No screenshot or visual check was made.
- FFmpeg operations were not run end-to-end in a unit test (FFmpeg is present on the build machine at
  `C:\Users\PC\.config\freebuff-desktop\runtimes\ffmpeg\b6.1.1\win32-x64\ffmpeg.exe` but not bundled).
- LibreOffice operations were not tested (LibreOffice is not installed).
- RAR extraction and 7z/RAR password paths were not tested (no fixtures).
- Explorer multi-select behavior of the context menu was not tested in Explorer. The registry values
  were tested.
- Idle RAM and CPU use were not measured.

## Engine audit (2026-12-29) - supersedes the earlier verification tables

FFmpeg, FFprobe and 7-Zip are now bundled; LibreOffice is detected automatically or configured.
The full conversion test matrix and each fix are in `docs/ENGINE_AUDIT_REPORT.md`.

- `cargo test --manifest-path src-tauri/Cargo.toml --lib -- --test-threads=1` -> 39 passed, 0 failed
  (27 unit tests + 12 real-file engine tests; LibreOffice 26.8.4 was used from a temporary
  extracted MSI through `FILEPOOL_SOFFICE`). Without LibreOffice the two LibreOffice test groups
  print SKIPPED.
- `npm run build` -> exit 0, `npm test` -> 15 passed.
- `npx tauri build` -> exit 0; installer 47.34 MiB, portable zip 64.66 MiB, both contain `tools/`.
- `--diagnostics` on the portable exe and on an isolated exe copy verified the resolution order.

## Earlier build result (before the engine audit)

`npx tauri build` -> exit 0 (release compile 6m 27s, 13 warnings).

| Artifact | Path | Size |
| --- | --- | --- |
| Application exe | `src-tauri/target/release/filepool.exe` | 19,958,272 bytes (19.0 MiB) |
| NSIS installer (per-user) | `src-tauri/target/release/bundle/nsis/FilePool_0.1.0_x64-setup.exe` | 5,303,891 bytes (5.06 MiB) |
| Portable zip | `dist-portable/FilePool-0.1.0-portable.zip` | 7,294,976 bytes (6.96 MiB) |

The NSIS tooling (makensis) was downloaded by the Tauri CLI during the build. The installer embeds
the exe compressed, so it is smaller than the exe.

## Smoke run of the portable exe (observed)

- Started `dist-portable/FilePool-0.1.0-portable/filepool.exe` (portable mode). The process stayed
  alive and reported `Responding=True`.
- `filepool.exe` process: working set 41.7 MB at 8 s and 41.7 MB at 14 s; CPU time 125 ms at 8 s and
  125 ms at 14 s (no measurable CPU use while idle).
- WebView2 child processes (the UI runtime): 6 new `msedgewebview2.exe` processes, 384.3 MB working
  set in total at the 14 s mark. This is the main memory cost of the Tauri/WebView2 UI.
- First start registered the HKCU Explorer verb (`...\SystemFileAssociations\.png\shell\FilePool.Convert`
  was present).
- `filepool.exe --unregister-shell` exited 0 and removed the FilePool registry keys (checked: `.png`
  verb and `Directory\shell\FilePool.CreateArchive` are both absent).
- The process was stopped and the test data folder and temp files were removed.
- The window was not visually inspected: no screenshot, no click-through, no check of every workspace.
- First start in portable mode created an empty `data` folder; `settings.json` is written on the first
  settings save.

## Registry LibreOffice detection, Dashboard/Converter text, installer rebuild (30 Dec 2026)

- LibreOffice is installed on this PC at `X:\_Softwares\_softwares\program\soffice.exe` (version 26.8.4.1), outside the standard folders. The old detection did not find it, so DOCX conversion was blocked. `deps.rs` now also reads the registry: `HKLM\SOFTWARE\LibreOffice\UNO\InstallPath`, App Paths `soffice.exe`, and the uninstall entry `InstallLocation` + `program`. Microsoft Office is detected (Word/Excel/PowerPoint) for information only; FilePool converts Office files only through LibreOffice. When neither suite is found, the install hint says so.
- Dashboard engine text corrected: FFmpeg, FFprobe and 7-Zip are bundled and offline; LibreOffice is optional and must be installed. Settings About text corrected the same way.
- File Converter: mixed lists now show a banner ("One target applies to the whole list...") and each skipped row shows `Skipped: <kind> → .<TARGET>`, e.g. `Skipped: video → .MP3`. The button shows `Convert N of M file(s)`. When LibreOffice is missing, a prompt panel (`officeBlockedNotice`) shows the winget command, a Download LibreOffice button and a Recheck engines button.
- Checks: `npm run build` exit 0; `npm test` 18 passed; `cargo test --lib` 39 passed (LibreOffice tests ran with the registry-detected copy, no `FILEPOOL_SOFFICE` needed).
- `npx tauri build` exit 0. New installer `FilePool_0.1.0_x64-setup.exe` (49,638,524 bytes) installed silently. Installed `filepool.exe --diagnostics` reports LibreOffice `source: "system"` at `X:\_Softwares\_softwares\program\soffice.exe`, version 26.8.4.1, and `ms_office_available: false`.
- Window check on the installed app: Dashboard shows Engine status FFmpeg Found, LibreOffice Found, with the new text. Mixed list (tone.wav + clip.mp4) shows the banner, `Skipped: video → .MP3`, `Convert 1 of 2 file(s)`. `memo.docx` converted to `memo.pdf` (19,039 bytes, `%PDF-1.7`); Processing History shows `Convert → PDF` Done, 1.25 KB → 18.6 KB, 7 s.
