# FilePool — Design Brief (handoff for UI phase)

## Product and problem
FilePool is an offline Windows app that converts, compresses, enhances and archives files. **Problem:** A Windows user who does not know file formats needs one window that finishes a file job in plain words and still keeps every control one click away, because today the full controls live in a separate Advanced window that feels like another app.

## Primary user and context
Student, office worker or small business owner on Windows. Offline, in a hurry, low confidence with formats. Mouse or touchpad. May not have LibreOffice, FFmpeg or 7-Zip. No accounts, no telemetry. The same person is the power user when they want exact control.

## Chosen concept and mental model
**A · The workbench.** One window. The main page has the plain start on top (drop zone, after files: top tray + 4 plain tiles) and a visible **All tools** area below (Converter, Optimizer, Enhancer, Archive Manager, Queue, History, Settings). A plain tile opens a task screen in the same window with plain choices and an open **All options** part. All tools open full tool screens in the same window, restyled in plain words. Settings opens as a large dialog over the window. Back returns to the main page at the same scroll and files. No sidebar, no second window, no old Dashboard, no collapsed Advanced sections, no floating toasts.

## Condensed flows
- **Convert:** drop/browse files → top tray → Convert tile → task screen: plain result cards (only tested targets, plain name + extension), skipped files listed in plain words, All options open (output folder, overwrite, defaults; "Open in Converter" moves the top list into Converter) → button "Convert N of M files" → working ("Working on file 2 of 3" + Cancel) → done ("N files ready. Saved next to your old files.", Show file / Open folder, failures with plain reason + Try again, Do more files). Missing LibreOffice → plain notice + Download LibreOffice + Check again; other files still convert.
- **Make smaller:** drop → Make smaller → plain presets ("Keep best quality", "Balanced", "Smallest file", "My own settings") with exact controls open below (photo quality, audio quality, video quality, shrink to %, remove PDF details, output folder) → Start → working → done.
- **Improve quality:** drop → Improve quality → three plain choices ("Look better", "Reach a size", "Add padding"), exact controls for the chosen one visible below → Start → working → done.
- **Zip / Unzip:** drop → Zip / Unzip; archives-only list reads "Unzip these files" → plain choices + all options (format, password + confirm, name, output folder; or destination, folder per archive) → locked archive asks for password only when needed (never stored) → Start → working → done.
- **Old tool from All tools:** main page → All tools → e.g. Optimizer → full screen with Back, own file list (Add files, Clear list), all old controls in the new look with plain labels and small technical hints → Start → working → done in the page → Back to the main page at the same place. Files dropped on a tool screen go to its list. Messages show inside the page.
- **Queue / History:** screens in the same window with Back. Queue: counts, Pause/Resume, Cancel all, Clear finished, task rows. History: search, filter, Export CSV, Clear history, rows with Open folder. Plain empty states.
- **Settings:** All tools → Settings dialog over the window. Left list of 14 sections (General without default workspace, Appearance, Themes incl. editor/import/export, Typography, File Handling, Conversion, Compression, Enhancement, Archive Management, Processing Engine incl. tool status/paths/recheck, Windows Integration, Privacy & Security, Storage & Temporary Files, About). Save changes / Cancel; failed save keeps dialog open with plain message. Header **Theme** button opens quick theme dialog (20 themes, Light/Dark).
- **Right-click:** Explorer action opens the same window at small quick size (or brings the open window to front) with the file in the top list and the task ready. Small size shows the task flow; Maximize shows the whole page with all tools. Normal launch opens large enough for the tiles and the start of All tools and remembers its last size.

## Navigation model
- **One OS window, one header:** left wordmark "FilePool" + tagline "Files stay on this PC"; right: secondary **Theme** button.
- **Main page:** drop zone (empty), top tray + "What do you want to do?" + 4 tiles (files added), All tools area (7 entries with plain name + one-line description + arrow), hint.
- **Task screens:** Back → heading → top tray → plain result choices → All options (open) → notices → Start/Back. States: task → working → done.
- **Tool screens:** Back → title + one-line plain help → own list or content. Converter, Optimizer, Enhancer, Archive Manager (tabs Create / Extract / Browse and test), Queue, History.
- **Overlays:** Settings dialog, Theme dialog, Password dialog, native confirms.
- Back always returns to the main page at the same scroll and files. Tiles never disappear; an unfitting tile stays visible with one plain line.

## Screen inventory (journey order)
| # | Screen / state | Primary action | Content priority | Kind |
|---|---|---|---|---|
| M1 | Main page, no files | Add files / drop | Promise → drop zone + Add files → 4 tiles waiting for files → All tools (7) | **Key** |
| M2 | Main page, files added | Pick a tile | Top tray → "What do you want to do?" → 4 tiles → All tools | **Key (hero)** |
| T1 | Task screen | Start (shows count) | Heading → top tray → plain result cards → All options (open) → notices → Start/Back | **Key** |
| W1 | Working | Cancel | Task name → "Working on file N of M" → progress bar → Cancel | Supporting |
| D1 | Done | Show file | "N files ready" → saved line → result rows → failed rows (reason + Try again) → Do more files | **Key** |
| S4 | Missing tool notice | Download/Install | Which files need which tool → one sentence → actions | Supporting |
| S7 | Password dialog | Unlock | Title → never-saved line → password field → error → actions | Supporting |
| A1 | Tool · Converter | Start | Heading → own tray → target selector → per-file status → output folder → Start | Supporting |
| A2 | Tool · Optimizer | Start | Heading → own tray → preset choices → exact controls → output folder → Start | Supporting |
| A3 | Tool · Enhancer | Start | Heading → own tray → 3 mode choices → mode controls → output folder → Start | Supporting |
| A4 | Tool · Archive Manager | Start per view | Tabs Create / Extract / Browse and test → own tray → controls → Start | Supporting |
| A5 | Tool · Queue | Pause / Resume | Counts → actions → task rows | Supporting |
| A6 | Tool · History | Open folder | Search/filter → rows → empty state | Supporting |
| A7 | Settings dialog | Save changes | Section list (14) → content → Save/Cancel | Supporting |
| A8 | Theme dialog | Pick a theme | Light/Dark → theme grid → Close | Supporting |
| A9 | Confirm dialog | Confirm | Short question → Confirm/Cancel | Supporting |

## Hero screen
**M2 — main page with files added.** Every job starts here and it carries both promises: plain 3-step start and all tools visible. M1 is the same page with the empty drop zone instead of the tray/tiles-ready state. Design M2 first.

## UX principles
1. Plain first, full control one click away: plain words lead; exact controls stay visible with plain names, short help and small technical hints (e.g. "Quality" + hint "CRF 28").
2. Nothing hidden: all 7 tools and Settings show on the main page from the start; all 4 tiles stay visible; no collapsed Advanced sections or menus.
3. One window, one place: tools open in the same window; Back returns to the same scroll and files; Settings is a dialog over the work.
4. One voice everywhere: old tool screens share the plain language and look of the plain tasks.
5. Never lose work: keep good results; plain reasons with Try again; originals never overwritten; passwords never stored or logged.

## Brand and tone
- Personality: calm, plain, helpful, quick.
- Must never feel: technical, cluttered, scary, or like two apps.
- Liked: simple drop-and-go tools with full control one click away. Disliked: settings-heavy "pro" utilities and hidden advanced modes.
- Competitors: online file converters, Windows built-in tools.
- Existing constraints: keep the approved design system — warm paper background, orange primary, tiles radius 22, plain tasks + plain result choices, 20 themes with Light and Dark, header Theme button. No brand assets to invent.

## Platform and accessibility
- Tauri 2 desktop app, Windows, one resizable window. No mobile. Small right-click size can be maximized; normal size remembers last size.
- Basic keyboard support: dialogs and forms work with Tab, Enter and Esc. Focus states stay visible. Full keyboard navigation and screen-reader labels are out of scope this version.
- Text size, theme and reduced motion settings apply everywhere, including old tool screens.
- No color-only meaning: status icons + text.
- Messages show inside the page, near their cause, never as floating toasts.

## Must-haves vs. won't-haves
**Must:** one window only; main page shows drop zone/tray, 4 tiles and All tools from the start; task screen with plain choices + open All options; all old tools as restyled full screens with own lists (Converter, Optimizer, Enhancer, Archive Manager, Queue, History) and all their controls; Settings dialog with 14 kept sections (theme editor, typography, file handling, engines, Windows integration, privacy, storage, about); plain names + short help + small technical hints everywhere; missing tool notice at point of use + full status in Settings; right-click small quick size with maximize + already-open to front + last normal size remembered; in-page messages; plain empty states; locked archive password dialog; 20 themes Light/Dark.
**Won't:** separate Advanced window, sidebar, old Dashboard, sidebar-only settings (default workspace, sidebar show/hide/collapse/width/order, card/table layout, dashboard widget toggles), floating toasts, full keyboard navigation/screen-reader labels, onboarding tour, other languages, new engines or formats, accounts, cloud, telemetry.

## Constraints for implementation
- Keep architecture, stack and all existing tool functions; no new engines or formats.
- Do not show untested conversions. Plain results come from backend capabilities.
- Remove window mode switching and the second-window "advanced" label; one window label only.
- Keep existing tests green; build with `npm run build`, test with `npx vitest run` and `cargo test --lib`.
