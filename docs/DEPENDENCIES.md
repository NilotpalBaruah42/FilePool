# FilePool dependencies

FilePool uses native Rust libraries for its core features. It does not bundle FFmpeg, LibreOffice or
any other external engine. No GPL/LGPL engine binary is redistributed with FilePool.

## Rust crates (backend, `src-tauri/Cargo.toml`)

| Crate | Version | Used for | License (upstream) |
| --- | --- | --- | --- |
| tauri | 2.x | Desktop shell, IPC, WebView2 host | MIT / Apache-2.0 |
| tauri-plugin-dialog | 2.x | Native open/save dialogs | MIT / Apache-2.0 |
| tauri-plugin-single-instance | 2.x | Forward CLI arguments to the running instance | MIT / Apache-2.0 |
| tauri-plugin-opener | 2.x | Open folders in Explorer | MIT / Apache-2.0 |
| serde / serde_json | 1.x | Settings, history, IPC serialization | MIT / Apache-2.0 |
| thiserror | 2.x | Error types | MIT / Apache-2.0 |
| tokio | 1.x | Async runtime (Tauri requirement) | MIT |
| zip | 2.6 | ZIP create/extract, AES-256, deflate/bzip2/zstd/xz | MIT |
| sevenz-rust2 | 0.30 | 7z create/extract/list, AES-256 | Apache-2.0 |
| unrar | 0.5 | RAR extract/list/test (vendored unrar code, extract only) | MIT (wrapper); unrar license: free to use, no RAR creation |
| tar | 0.4 | TAR read/write | MIT / Apache-2.0 |
| flate2 | 1.x | GZ | MIT / Apache-2.0 |
| bzip2 | 0.6 | BZ2 | MIT / Apache-2.0 |
| xz2 | 0.1 | XZ | MIT / Apache-2.0 |
| image | 0.25 | Image decode/encode (PNG, JPEG, GIF, BMP, TIFF, ICO, WebP decode) | MIT / Apache-2.0 |
| lopdf | 0.48 | PDF read/write, text extraction, recompression | MIT |
| calamine | 0.41 | XLSX/XLS/ODS reading | MIT |
| rust_xlsxwriter | 0.107 | XLSX writing | MIT / Apache-2.0 |
| csv | 1.x | CSV reading/writing | MIT / Unlicense |
| winreg | 0.56 | HKCU Explorer context-menu registration | MIT |
| fs2 | 0.4 | Disk-free-space check | MIT / Apache-2.0 |
| base64 | 0.22 | Background image data URL | MIT / Apache-2.0 |
| regex | 1.x | Text parsing helpers | MIT / Apache-2.0 |

Transitive crates follow the licenses of the crates above (mostly MIT / Apache-2.0). The workspace
manifest is at the repository root (`Cargo.toml`), and `Cargo.lock` at the root pins every crate.
Run `cargo tree --manifest-path src-tauri/Cargo.toml` to list the full tree.

## Frontend packages (`package.json`)

| Package | Used for | License |
| --- | --- | --- |
| react / react-dom 19 | UI | MIT |
| zustand 5 | UI state store | MIT |
| lucide-react | Icons | ISC |
| @tauri-apps/api, plugin-dialog | Frontend IPC and native dialogs | MIT / Apache-2.0 |
| vite 8, @vitejs/plugin-react | Build tool | MIT |
| typescript 5.9 | Type checking | Apache-2.0 |
| vitest 5 | Unit tests | MIT |
| @tauri-apps/cli 2 | Build and bundle | MIT / Apache-2.0 |

No Electron. No separate web server. No runtime network library.

## Optional external engines (not bundled)

| Engine | Used for | Notes |
| --- | --- | --- |
| FFmpeg / FFprobe | Audio and video conversion, optimization, enhancement, size target, metadata probing | User-installed. Not redistributed. Found via Settings path, `FILEPOOL_FFMPEG`, app folder `tools/`, or PATH. |
| LibreOffice (`soffice.exe`) | Office document and e-book conversions (DOCX, DOC, ODT, RTF, PPTX, PPT, ODP, XLSX/XLS/ODS, EPUB and others) | User-installed. Not redistributed. Found via Settings path, `FILEPOOL_SOFFICE`, app folder `tools/`, PATH, or standard Program Files locations. |

When an optional engine is missing, the formats that need it are not listed. The rest of FilePool
works normally.

## Runtime dependencies on Windows

- Microsoft Edge WebView2 runtime (installed by default on Windows 11 and current Windows 10).
  Tauri's NSIS installer installs it if it is missing.
- No other runtime, no Node.js, no Python, no Java.
