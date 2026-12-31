# FilePool engine audit and conversion test report

Date: 2026-12-29. This report lists what was changed to make file processing work, and the real
tests that were run on real files. Nothing in the result tables is a mock result.

Note for 0.4.1: the prebuilt FFmpeg, FFprobe and 7-Zip binaries were removed from the repository and
installer. The "bundled tools" details below describe the 0.4.0 audit. FilePool now uses tools that
the user installs or places in a `tools` folder next to `filepool.exe`.

## 1. What was wrong and what changed

| Area | Problem found | Change |
| --- | --- | --- |
| FFmpeg / FFprobe | Tools were searched in each module, not bundled, FFprobe was not used, progress never moved (`-progress pipe:1` was missing), no post-conversion integrity check, cancel only killed the first process. | New central `deps` module. FFmpeg 6.1.1 and FFprobe 6.1.1 (gyan.dev essentials, GPLv3) are bundled in `resources/tools`. Resolution order: Settings path → `FILEPOOL_FFMPEG`/`FILEPOOL_FFPROBE` → bundled `tools/` next to the exe → `PATH`. Every candidate must answer `-version`. Progress uses `-progress pipe:1`. Every output is checked with FFprobe (stream type must match) and size > 0. Cancel and timeout kill the whole process tree. |
| LibreOffice | Detection only looked in two fixed folders. Exit codes and output were discarded, errors were generic, a broken DOCX that was really text was "converted" to PDF and looked like success, wrong filters for PDF/Draw and slides/Impress targets failed after being advertised. | Detection moved to `deps`: Settings path → `FILEPOOL_SOFFICE` → bundled → PATH → Program Files / Program Files (x86) / LOCALAPPDATA (including versioned `LibreOffice*` folders). Uses `soffice.com` on Windows so exit codes and output are captured. Each conversion uses a fresh, isolated user profile, 300 s timeout, cancel kills the process tree, stdout/stderr are captured and shown on failure. Zip/OLE/PDF magic checks reject damaged inputs before LibreOffice runs. Output is verified by type (%PDF, ZIP/OLE header, HTML/RTF check). Filter names are correct per family (Writer, Calc, Impress, Draw). When LibreOffice is missing the task fails with a message that names it, gives the `winget` command and the download link. Settings shows a dependency card with an "Open download page" button. |
| Archive / RAR | Only the native unrar reader was used. | 7-Zip 23.01 (`7z.exe` + `7z.dll`, LGPL) is bundled. RAR extraction and archive tests use 7-Zip when present; unrar stays as fallback. 7-Zip unpacks into a private staging folder, then every file goes through the same `ExtractGuard` (path traversal, device names, ADS, links, size/count/ratio/depth limits, overwrite policy). Passwords are passed with `-p` and never prompt (a dummy `-p-` is used when no password is given). Errors are mapped to "encrypted, enter password", "wrong password", "corrupted or not a real archive". Extraction fails if 7-Zip reports any error or if fewer files arrive than the archive declares. |
| Capability audit | Three conversions were advertised but do not work: PDF → DOCX (LibreOffice opens PDF in Draw, Word export fails), PPTX → TXT (Impress has no TXT export), EPUB → PDF/DOCX/EPUB (LibreOffice command-line EPUB import fails). | PDF → DOCX removed; PDF → HTML and PDF → ODT kept (tested). PPTX → TXT removed; PPTX → HTML fixed with the Impress HTML filter (tested). EPUB → TXT and EPUB → HTML are now done natively (EPUB is a ZIP of XHTML) and work without LibreOffice (tested). |

## 2. Dependency manager (`src-tauri/src/deps.rs`)

One module detects every external tool, reports path, version, source
(bundled / configured / environment / path / system), functional state, what the tool is needed
for, installation instructions and a download URL. `--diagnostics` prints this report and the
capability list as JSON and exits without opening a window or touching the registry.

Bundled tools (`src-tauri/resources/tools`, installed to `tools/` next to `filepool.exe`):

| File | Version | License |
| --- | --- | --- |
| ffmpeg.exe | FFmpeg 6.1.1-essentials (gyan.dev) | GPLv3 (`GPL-3.0.txt` included; source: https://www.gyan.dev/ffmpeg/builds/ , https://ffmpeg.org) |
| ffprobe.exe | FFprobe 6.1.1-essentials | GPLv3 |
| 7z.exe, 7z.dll | 7-Zip 23.01 (x64) | LGPL (`7-Zip-License.txt` included) |
| LibreOffice | not bundled | user installs it (MPL-2.0) |

## 3. Test environment

- Bundled FFmpeg 6.1.1 (essentials build, libx264, libvpx-vp9, libmp3lame, libvorbis, libopus, aac, flac, pcm_s16le).
- Bundled 7-Zip 23.01.
- LibreOffice 26.8.4: downloaded the official MSI from documentfoundation.org and extracted it with
  `msiexec /a` to a temporary folder. It was NOT installed system-wide. Tests found it with
  `FILEPOOL_SOFFICE`. When that variable is not set the LibreOffice tests print `SKIPPED` and do not pass silently.
- RAR fixtures: `unicode.rar` and `crypted.rar` from the unrar crate test data (MIT), copied to
  `src-tauri/tests/fixtures/rar`. Password of `crypted.rar`: `unrar`.
- All other fixtures (WAV, MP3, MP4, PNG, PDF, DOCX, PPTX, ODS, XLS, EPUB, ZIP, 7z, corrupt files) are
  generated by the tests with FFmpeg, the image crate, lopdf or LibreOffice itself.

Commands:

```
cargo test --manifest-path src-tauri/Cargo.toml --lib -- --test-threads=1     # 39 passed
npm test                                                                       # 15 passed
```

## 4. Conversion test matrix (backend = engine actually used)

### Images (native Rust `image` crate) — real files

| Conversion / operation | Backend | Dependency | Result |
| --- | --- | --- | --- |
| PNG → JPG, BMP, GIF, TIFF, ICO | native | none | pass (unit test `image_ops::convert_and_optimize_roundtrip`) |
| Image optimize (JPG/PNG re-encode) | native | none | pass (`image_ops::convert_and_optimize_roundtrip`) |
| Image upscale Lanczos/Bicubic/Bilinear/Nearest (100×80 → 200×160) | native | none | pass (`image_ops::enhance_quality_upscales`, `engine_tests_enhance_audio_video_and_images`) |
| Image size target with real pixels (target 300,000 → 306,979 bytes, 363×290) | native | none | pass (`engine_tests_enhance_audio_video_and_images`) |
| Image padding with label (exact size) | native | none | pass (`image_ops::padding_is_labelled_and_exact`) |
| WebP source decoding | native | none | supported by decoder; not covered by an engine test |

### Audio (FFmpeg)

| Conversion / operation | Backend | Dependency | Result |
| --- | --- | --- | --- |
| WAV → MP3 | FFmpeg libmp3lame | bundled FFmpeg | pass, 2.00 s audio verified with FFprobe |
| WAV → FLAC | FFmpeg flac | bundled FFmpeg | pass |
| WAV → OGG | FFmpeg libvorbis | bundled FFmpeg | pass |
| WAV → AAC | FFmpeg aac | bundled FFmpeg | pass |
| WAV → M4A | FFmpeg aac | bundled FFmpeg | pass |
| MP3 → WAV | FFmpeg pcm_s16le | bundled FFmpeg | pass |
| OGG → FLAC | FFmpeg flac | bundled FFmpeg | pass |
| Optimize MP3 (320 kbps → max compression) | FFmpeg | bundled FFmpeg | pass, 163,048 → 48,946 bytes |
| Optimize WAV/FLAC | — | — | rejected on purpose (lossless cannot shrink) |
| Enhance quality (MP3 re-encode) | FFmpeg | bundled FFmpeg | pass |
| Enhance size target (MP3 4 s, target 96,000 → 97,846 bytes) | FFmpeg | bundled FFmpeg | pass |
| Invalid input (garbage `.mp3`, empty `.wav`, missing file) | FFmpeg | bundled FFmpeg | pass: clear error, no output file left |
| Cancel in the middle of a conversion | FFmpeg | bundled FFmpeg | pass: stops in ~0.9 s, "Cancelled by user", no output file |

### Video (FFmpeg)

| Conversion / operation | Backend | Dependency | Result |
| --- | --- | --- | --- |
| MP4 → MKV, MOV, AVI, WebM | FFmpeg libx264 / libvpx-vp9 + aac/opus | bundled FFmpeg | pass, video + audio + duration verified with FFprobe |
| MKV → MP4 | FFmpeg libx264 + aac | bundled FFmpeg | pass |
| Optimize MP4 (max compression: 720p cap, CRF 34, fast) | FFmpeg | bundled FFmpeg | pass, 268,485 → 94,465 bytes, audio and video kept |
| Enhance quality (CRF re-encode) | FFmpeg | bundled FFmpeg | pass |
| Enhance size target (MP4, target 400,000 → 134,115 bytes, reported as codec limit) | FFmpeg | bundled FFmpeg | pass with honest message |
| Video optimize when output is not smaller | FFmpeg | bundled FFmpeg | fails with real before/after numbers, no file kept (existing logic) |

### Documents (native Rust + LibreOffice)

| Conversion / operation | Backend | Dependency | Result |
| --- | --- | --- | --- |
| TXT/MD/HTML/RTF → TXT, HTML, RTF, PDF | native (lopdf) | none | pass (`docs::*`, `ops::convert_txt_to_pdf_uses_native_engine`) |
| PDF → TXT | native (lopdf) | none | pass (roundtrip test) |
| PDF optimize: metadata removal + stream recompression | native (lopdf) | none | pass: 7,673 → 688 bytes, text kept, Info removed. Tiny already-small PDF: honest refusal, original kept |
| TXT → DOCX | LibreOffice | LibreOffice 26.8.4 | pass, 5,045 bytes valid DOCX |
| DOCX → PDF | LibreOffice (writer_pdf_Export) | LibreOffice | pass, 19,779 bytes, %PDF header verified |
| DOCX → ODT, TXT, HTML, RTF | LibreOffice | LibreOffice | pass; TXT content contains the source sentence |
| PDF → HTML, ODT | LibreOffice (Draw) | LibreOffice | pass |
| ODT → PDF | LibreOffice | LibreOffice | pass |
| PPTX → PDF, ODP, HTML | LibreOffice (Impress) | LibreOffice | pass |
| Broken DOCX (garbage with .docx name) | validation before LO | none | pass: "not a valid .docx document", no output |
| PDF → DOCX | — | — | removed from advertised targets (LibreOffice Draw cannot write DOCX) |
| PPTX → TXT | — | — | removed from advertised targets (no Impress TXT filter) |

### Spreadsheets (native Rust + LibreOffice)

| Conversion / operation | Backend | Dependency | Result |
| --- | --- | --- | --- |
| CSV → XLSX, HTML, TXT | native (calamine/rust_xlsxwriter) | none | pass (`docs::sheet_roundtrip_csv_xlsx_html` + engine test) |
| XLSX → CSV, HTML, TXT | native | none | pass |
| XLSX → PDF, ODS, XLS | LibreOffice (Calc) | LibreOffice | pass (PDF %PDF verified, CSV content verified after roundtrip) |
| ODS → CSV | LibreOffice / calamine | LibreOffice for fixture | pass |
| XLS → CSV | LibreOffice | LibreOffice for fixture | pass |

### E-books (native)

| Conversion / operation | Backend | Dependency | Result |
| --- | --- | --- | --- |
| EPUB → TXT, HTML | native (ZIP + XHTML → text) | none | pass, book text verified, works with LibreOffice and FFmpeg marked missing |
| EPUB → PDF, DOCX, EPUB | — | — | removed (LibreOffice command-line EPUB import fails) |
| MOBI / AZW3 | — | — | never advertised |

### Archives (native Rust + 7-Zip)

| Operation | Backend | Dependency | Result |
| --- | --- | --- | --- |
| Create ZIP / extract ZIP (roundtrip) | native `zip` | none | pass (`ops::archive_create_then_extract_roundtrip`) |
| Create 7z with AES-256 password + extract with correct password + test | native `sevenz-rust2` | none | pass |
| Extract encrypted 7z with wrong password | native | none | fails with password error; nothing accepted |
| RAR extract (plain, Unicode file name) | 7-Zip 23.01 CLI | bundled 7-Zip | pass, 1 file, 17 bytes, name preserved |
| RAR extract (plain) with 7-Zip missing | unrar 0.5.8 (fallback) | none | pass, same file |
| Encrypted RAR, no password | 7-Zip | bundled 7-Zip | fails: "This archive is encrypted. Enter the password and try again."; nothing extracted |
| Encrypted RAR, wrong password | 7-Zip | bundled 7-Zip | fails: wrong password message |
| Encrypted RAR, correct password (`unrar`) | 7-Zip | bundled 7-Zip | pass, 1 file, 18 bytes |
| RAR test with correct / missing password | 7-Zip | bundled 7-Zip | pass / fails with password error |
| Corrupted RAR (garbage with .rar name) | 7-Zip | bundled 7-Zip | fails: "Cannot open the file as archive"; nothing extracted |
| TAR, GZ, BZ2, XZ create/extract | native | none | existing unit tests; not part of this audit's fixture matrix |
| RAR creation | — | — | not supported (never advertised) |

### Scenario B: dependencies missing (simulated with detection disabled)

| Check | Result |
| --- | --- |
| Capability list without FFmpeg / LibreOffice | audio/video targets empty, `mp3`/`docx`/`pptx` absent, native image and native document formats stay, optimize/enhance kinds keep only image/pdf or image. Pass. |
| WAV → MP3 without FFmpeg | "FFmpeg is missing or not usable. … bundled … winget install Gyan.FFmpeg … Settings > Processing Engine." Pass. |
| DOCX → PDF without LibreOffice | "LibreOffice is missing or not usable. … winget install TheDocumentFoundation.LibreOffice … libreoffice.org … Settings > Processing Engine." Pass. |
| Optimize / Enhance MP3 without FFmpeg | same FFmpeg dependency message, not a generic error. Pass. |
| Every missing dependency row | has `install_hint` and an `https://` download link. Pass. |
| Package layout without tools folder | The release exe has no build-machine path; `--diagnostics` on the packaged copy shows the real state (see section 5). |

## 5. Packaged build verification

`npx tauri build` -> exit 0.

| Artifact | Path | Size |
| --- | --- | --- |
| Application exe | `src-tauri/target/release/filepool.exe` | 20,219,904 bytes (19.3 MiB) |
| NSIS installer | `src-tauri/target/release/bundle/nsis/FilePool_0.1.0_x64-setup.exe` | 49,641,853 bytes (47.34 MiB) |
| Portable zip | `dist-portable/FilePool-0.1.0-portable.zip` | 67,803,254 bytes (64.66 MiB) |

NSIS installer contents (listed with 7-Zip): `filepool.exe`, `tools\ffmpeg.exe`, `tools\ffprobe.exe`,
`tools\7z.exe`, `tools\7z.dll`, `tools\GPL-3.0.txt`, `tools\7-Zip-License.txt`. The portable folder has
the same `tools` folder next to `filepool.exe`.

`filepool.exe --diagnostics` on the portable package (this machine, LibreOffice not installed):

| Dependency | Found | Functional | Source | Version |
| --- | --- | --- | --- | --- |
| FFmpeg | yes | yes | bundled (`<portable>\tools\ffmpeg.exe`) | 6.1.1-essentials (gyan.dev) |
| FFprobe | yes | yes | bundled (`<portable>\tools\ffprobe.exe`) | 6.1.1-essentials (gyan.dev) |
| LibreOffice | no | no | — | — (has install hint with winget command and URL) |
| 7-Zip | yes | yes | bundled (`<portable>\tools\7z.exe`) | 7-Zip 23.01 |

`filepool.exe --diagnostics` on a copy of the exe alone in an empty folder, with `PATH` reduced to
`C:\Windows\System32` (simulates a machine without the bundled folder):

| Dependency | Found | Source |
| --- | --- | --- |
| FFmpeg | no | — (detail: "FFmpeg was not found.") |
| FFprobe | no | — |
| LibreOffice | no | — |
| 7-Zip | yes | system (found in `C:\Program Files\7-Zip`, a standard install folder) |

This confirms that the release exe does not use any path from the build machine, that the bundled
tools are found from the application folder, and that missing tools are reported as missing.

Smoke run of the portable exe: the window process stayed alive, reported `Responding=True`, working
set 29.1 MB, 125 ms CPU time after 7 s. It registered the HKCU Explorer verb; `--unregister-shell`
exited 0 and removed it again. The GUI was not visually inspected.

Not verified on the packaged exe: running a conversion through the window (the window was not
clicked through). Conversions were tested through the same `ops::execute` code path the queue uses.

## 6. Not tested / known limits

- No real RAR file with Unicode encrypted names was tested beyond the two small fixtures.
- Multi-volume RAR, RAR5 recovery records and solid archives were not tested through 7-Zip.
- TAR/GZ/BZ2/XZ extraction was not part of the new real-file matrix (existing native code and unit tests only).
- Presentation fixtures (PPTX) were created from a minimal FODP with LibreOffice; complex decks with
  embedded media were not tested.
- EPUB conversion reads text only; images and layout are not kept.
- LibreOffice and FFmpeg behavior on other versions was not tested; only the versions listed above.
- The GUI was not clicked through. Engine behavior was tested through the same `ops::execute` path the
  queue uses, and the packaged exe was checked with `--diagnostics` and a start smoke run.

## 7. Update (30 Dec 2026): registry detection and window verification

- LibreOffice 26.8.4.1 on the test PC is installed at `X:\_Softwares\_softwares\program\soffice.exe`, outside Program Files and not on PATH. The old detection missed it. `deps.rs` now also reads `HKLM\SOFTWARE\LibreOffice\UNO\InstallPath`, App Paths `soffice.exe` and the uninstall entry. Microsoft Office (not installed on the test PC) is reported for information only; it is not used for conversion.
- On the rebuilt and installed app, `--diagnostics` reports LibreOffice `source: "system"` at the X: path, and `ms_office_available: false`.
- Window check on the installed app: Dashboard engine text is correct (FFmpeg and LibreOffice Found; FFmpeg, FFprobe, 7-Zip bundled; LibreOffice optional). Mixed audio/video list shows the one-target banner and `Skipped: video → .MP3`. `memo.docx` → `memo.pdf` finished in the window: Processing History shows Done (1.25 KB → 18.6 KB, 7 s), output file 19,039 bytes with `%PDF-1.7` header.
- Not tested: the missing-LibreOffice prompt panel on a PC without LibreOffice (its texts are covered by unit tests only).
