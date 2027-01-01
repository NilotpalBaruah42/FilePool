# FilePool — UX Brief

## Problem framing
**Problem statement:** A Windows user who does not know file formats needs one window that finishes a file job in plain words and still keeps every control one click away, because today the full controls live in a separate Advanced window that feels like another app.

**Primary user:** A student, office worker or small business owner on Windows, offline and in a hurry, with low confidence in file formats. The same person is the power user when they want exact control.

**Scenarios:** shrink a big photo; turn a Word file into a PDF with a plain missing-tool notice; set exact quality in Optimizer; zip files or unlock an archive; right-click a file for quick work in the small window, then maximize for all tools.

## Chosen concept
**A · The workbench (Recommended, picked).**
Mental model: "My desk has a quick action bar on top and a toolbox list under it."
One window. The main page has the drop zone, 4 plain tiles and a visible **All tools** area below. Plain tiles open a task screen in the same window with plain choices and an always-visible **All options** part. All tools open full tool screens in the same window, restyled with plain words. Settings opens as a large dialog over the window. Back returns to the main page at the same scroll and files.

### Rejected concepts
- **B · The open bench:** One long page with every tool and every control expanded at once. Lost because the first screen becomes crowded and slow, which hurts the beginner the app is made for.
- **C · The tool cabinet:** Fixed top row of plain entries (Start, Convert, Shrink, Improve, Zip, Queue, History, Settings); each opens a full screen in place. Lost because tools are not listed on the main page and the top row feels like the old sidebar.

## User journey map
| Stage | Goal | Actions | Thoughts / feelings | Pains | Opportunities |
|---|---|---|---|---|---|
| First open | Understand what the app does | Open FilePool | "What does this do?" | Old Advanced split made two apps | One line promise, drop zone, 4 tiles, All tools visible below |
| Add files | Put files in | Drop anywhere or click Add files | "I hope this is safe" | Fear of losing originals | "Nothing leaves this PC"; files in a simple tray |
| Pick task | Say what they want | Click one of 4 plain tiles | Fear of a wrong pick | Format words confuse | All 4 tiles always visible; unfitting tiles show one plain line |
| Pick result | Choose output | Click a plain result card | "Is this the right one?" | Too many options | Plain names + extension; All options open below for exact control |
| Exact control | Set a value | Open All tools, or use All options | "I know what I want" | Old controls hidden in Advanced | Every tool one click away; plain labels with small technical hints |
| Run and finish | Get the file | Start, watch progress, Show file | "Did it work?" | Long tasks worry | "Working on file 2 of 3", Cancel, results with Show file / Open folder |
| Day 100 | Repeat and adjust | Reuse tools, tune presets, check History, Queue | "Let me get in fast" | Repetition | Same one window; tools open in one click; Back keeps the place |
| Right-click | Quick fix from Explorer | Right-click a file → FilePool action | "Just do this one thing" | Big window in the way | Small quick window with the task ready; maximize shows all tools |

## User flows

### 1. Convert (plain task)
Happy path:
1. Open FilePool. The main page shows the drop zone, 4 tiles and All tools.
2. Drop files anywhere or click **Add files**. Files show in the top tray with name, type word, size and remove button.
3. Click **Convert**. The task screen opens in the same window.
4. Pick a plain result (for example "PDF document", "JPG photo"). The card shows the plain name and the extension.
5. Optionally look at the **All options** part: every control for Convert on the top list, open and visible (output folder, overwrite, defaults). No collapsed sections.
6. Click **Convert 1 file** (or "Convert N of M files"). **Back** returns to the main page at the same scroll.
7. Working state: "Working on file 2 of 3" with progress and Cancel.
8. Done state: "3 files ready. Saved next to your old files." Each row has Show file and Open folder. **Do more files** clears the tray back to the main page.

Alternative paths:
- Missing LibreOffice for Word, Excel or PowerPoint files: plain notice with **Download LibreOffice** and **Check again**; other files still convert.
- Files that cannot become the chosen result: plain notice lists them and tells the user to pick another result or remove them.
- Locked archive: password dialog only for unzip; never stored or logged.
- No valid target: Start is disabled with a plain line.

Failure and recovery:
- A file fails: good results are kept. Failed row shows a plain reason and **Try again**.
- All files fail: heading says FilePool could not finish these files; each row has a reason and Try again.

### 2. Make smaller (plain task)
1. Drop files → click **Make smaller**.
2. Task screen shows plain presets: "Keep best quality", "Balanced", "Smallest file", "My own settings". All options stay open below with exact controls (photo quality, audio quality, video quality, shrink photos to %, remove PDF details, output folder).
3. Start → working → done. Files that cannot be made smaller are listed with the reason.

### 3. Improve quality (plain task)
1. Drop photos, videos or other files → click **Improve quality**.
2. Task screen shows three plain choices: "Look better", "Reach a size", "Add padding". Each choice has a one-line plain description; the exact controls for it stay visible below.
3. Start → working → done. A size that is not a valid number shows a plain message in the page.
4. If no choice fits the files, the notice says so in plain words and Start is disabled.

### 4. Zip / Unzip (plain task)
1. Drop files, folders or archives → click **Zip / Unzip**.
2. If all files are archives, the screen says "Unzip these files"; otherwise "Zip these files".
3. Zip: plain choices for format (plain name + extension), optional password with a second field to confirm, name, output folder — all visible in All options. Unzip: destination, "make a folder for each archive", output folder.
4. Locked archive asks for the password in a dialog before work starts; a wrong password shows a plain retry line.
5. Start → working → done.

### 5. Old tool from All tools (full control)
1. On the main page, scroll to **All tools**. Entries: Converter, Optimizer, Enhancer, Archive Manager, Queue, History, Settings. Each shows plain name, one-line description and an arrow.
2. Click **Optimizer**. It opens as a full screen in the same window, with a Back button, its own file list (Add files, Clear list), all its old controls in the new look, plain labels and small technical hints.
3. Set values, click Start. The screen moves to working, then done, with results inside the page. Messages show in the page, never as floating toasts.
4. **Back** returns to the main page at the same scroll and files.
5. Files dropped while a tool screen is open go to that tool's list.
6. If the user opened the tool from a task screen's All options (see flow 6), the top list moves into that tool.

### 6. Task list moves into a tool
1. On a task screen with the top list, the All options part includes **Open in Converter** (or the matching old tool).
2. Click it. The tool screen opens and takes over the top list files. The top list is now empty on the main page.
3. Back returns to the main page at the same scroll.

### 7. Queue and History
1. **Queue** opens from All tools as a screen in the same window: waiting/running/done/failed/cancelled counts, Pause/Resume, Cancel all, Clear finished, task rows with progress and per-row actions. Empty state: plain line with a hint to start a task.
2. **History** opens from All tools: search, status filter, Export CSV, Clear history, rows with status, sizes and Open folder. Empty state: plain line.

### 8. Settings dialog
1. Click **Settings** in All tools. A large dialog opens over the window. The page behind keeps its files and place.
2. Left side lists all kept sections: General (no default workspace), Appearance, Themes, Typography, File Handling, Conversion, Compression, Enhancement, Archive Management, Processing Engine, Windows Integration, Privacy & Security, Storage & Temporary Files, About.
3. Themes: pick a theme, Light/Dark, create, edit, duplicate, import, export. Processing Engine: tool status (LibreOffice, FFmpeg, FFprobe, 7-Zip), paths, recheck. Windows Integration: register or remove Explorer menu entries. Storage: clear temporary files. About: version and offline note.
4. **Save changes** saves and closes; **Cancel** and Esc close without saving. Unsaved changes show a plain note; a failed save shows a plain message and keeps the dialog open.
5. Header **Theme** button still opens the quick theme picker dialog (20 themes, Light and Dark).

### 9. Right-click quick flow
1. Right-click a file in Explorer → FilePool action (convert, optimize, enhance, create archive, extract archive, open with).
2. If FilePool is closed: it opens at small quick size with the file in the top list and the matching task ready.
3. If FilePool is open: the same window comes to front with the file and task; from right-click it comes at small quick size.
4. The small size shows the task flow. **Maximize** is allowed and shows the whole page with all tools.
5. Close the task or click Do more files. Normal launch opens large enough to show tiles and the start of All tools and remembers its last size.

## Information architecture
- **One OS window, one header:** FilePool wordmark + tagline "Files stay on this PC"; right side: **Theme** button (dialog).
- **Main page (view 1):** drop zone (no files), top file tray (with files), 4 plain tiles, All tools area (7 entries: Converter, Optimizer, Enhancer, Archive Manager, Queue, History, Settings).
- **Task screens (view 2, from a tile):** Back, task heading, top tray, plain result choices, All options (every control, open), notices, Start.
  - States: task → working → done.
- **Tool screens (views 3–8, from All tools):** Back, tool heading, plain help, own file list or content. Converter, Optimizer, Enhancer, Archive Manager (Create / Extract / Browse and test), Queue, History.
- **Overlays:** Settings dialog, Theme dialog, Password dialog, native confirm dialogs for destructive actions.
- **Global rules:** Back always returns to the main page at the same scroll and files. Messages show inside the page. No sidebar, no second window, no old Dashboard.

## Screen inventory
| # | Screen / state | Purpose (job) | Primary action | Secondary | Content in priority order | States | Must be obvious at a glance | Kind |
|---|---|---|---|---|---|---|---|---|
| M1 | Main page, no files | Start a job | Add files (or drop) | Open All tools, Theme | Promise line → drop zone + Add files → 4 tiles (waiting for files) → All tools (7 entries) | First-time and returning same; loading; load error | "Drop files here" and every tool is already visible below | **Key** |
| M2 | Main page, files added | Pick a task or a tool | One of 4 tiles | Remove file, Add files, Clear, tool entry, Theme | Top tray → "What do you want to do?" → 4 tiles → All tools | Empty, mixed files, all 4 tiles visible, unfitting tile shows plain line, scroll position kept | Plain tasks and all tools on one page | **Key (hero)** |
| T1 | Task screen | Choose a plain result and run | Start (shows count) | Back, remove file, Open in [tool] | Heading + plain subtitle → top tray → plain result cards → All options (open) → notices → Start/Back | No valid result, skipped files, missing tool, custom values | Plain choices first; exact controls visible below | **Key** |
| W1 | Working | Show progress and allow stop | Cancel | — | Task name → "Working on file 2 of 3" → progress bar → Cancel | 0–100%, single file vs many | Work is running and can be stopped | Supporting |
| D1 | Done | Get the result | Show file (first result) | Open folder, Try again, Do more files | Heading ("N files ready") → saved line → result rows → failed rows with reason + Try again → Do more files | All done / some failed / all failed / cancelled | Where the files are and what failed | **Key** |
| S4 | Missing tool notice | Explain and fix | Download/Install | Check again, Back | Which file type needs which tool → one sentence → actions | LibreOffice, FFmpeg, 7-Zip | Help sits where the tool is needed | Supporting |
| S7 | Password dialog | Unlock an archive | Unlock | Cancel | Title → plain line (never saved) → password field → error line → actions | Wrong password, empty field | Password is asked only when needed | Supporting |
| A1 | Tool · Converter | Full convert control | Start | Back, Add files, Clear list, remove, choose target | Heading + help → own tray → result selector → per-file status → output folder → Start | Empty list, skipped files, LibreOffice missing, working, done | Full old control in plain words; own list | Supporting |
| A2 | Tool · Optimizer | Full shrink control | Start | Back, Add files, Clear list | Heading + help → own tray → preset choices → exact controls (quality, size, audio, video, PDF details) → output folder → Start | Preset vs my own settings; unsupported files; working; done | Exact values with plain labels + small hints | Supporting |
| A3 | Tool · Enhancer | Full improve control | Start | Back, Add files, Clear list | Heading + help → own tray → mode choices (Look better / Reach a size / Add padding) → controls for the mode → output folder → Start | Each mode; invalid size; skipped files; working; done | Three modes explained in plain words | Supporting |
| A4 | Tool · Archive Manager | Create, extract, test archives | Start (per view) | Back, tabs Create / Extract / Browse and test, Add files/folders, Clear | Tabs → own tray → format, password + confirm, level, name, output folder (Create) or destination, per-archive folder, output folder (Extract) or pick archive and test/browse (Browse) | Locked archive, wrong password, unsupported password format, empty list, results | Three archive jobs clearly separated | Supporting |
| A5 | Tool · Queue | Watch and control work | Pause / Resume | Back, Cancel all, Clear finished, per-row actions | Counts → Pause/Resume + Cancel all + Clear finished → task rows with progress | Empty, running, paused, failed rows | What is waiting, running and done | Supporting |
| A6 | Tool · History | Review past work | Open folder on a row | Back, search, filter, Export CSV, Clear history | Search + filter + counts → rows → empty state | Empty, filtered empty, many rows | History stays on this PC; passwords never shown | Supporting |
| A7 | Settings dialog | Change every setting | Save changes | Cancel/Esc, Reset, section list, theme editor actions, engine actions, shell register/remove, clear temp | Section list (14) → section content → Save/Cancel footer | Clean vs unsaved, save error, engine recheck, theme editor open, import/export | All settings sections listed; Save needed to keep changes | Supporting |
| A8 | Theme dialog | Quick look change | Pick a theme | Light/Dark, Close | Mode toggle → theme grid → Close | 20 themes, dark/light | Saves at once | Supporting |
| A9 | Delete/clear confirm | Prevent loss | Confirm | Cancel | Short question → Confirm/Cancel | — | Clear consequence | Supporting |

### Hero screen
**M2 — main page with files added.** Every job starts here, and it carries both promises at once: the plain 3-step start (tray + 4 tiles) and the always-visible All tools area. Design this screen first; it sets the language for the task screens, tool screens and dialogs. M1 is the same page without files.

## UX principles
1. **Plain first, full control one click away.** Every screen leads with plain words. Exact controls stay visible on the same screen, with plain names, short help and small technical hints.
2. **Nothing hidden.** All 7 tools and Settings show on the main page from the start. All 4 tiles stay visible; a tile that does not fit the files shows a plain line instead of disappearing. No collapsed "Advanced" sections and no menus.
3. **One window, one place.** Tools open in the same window. Back returns to the main page at the same scroll and files. Settings sits over the work in a dialog.
4. **One voice everywhere.** Old tool screens use the same plain language and look as the plain tasks.
5. **Never lose work.** Good results are kept. Failed files get a plain reason and Try again. Originals are never overwritten. Passwords are never stored or logged.

## Voice and tone
Short, active sentences. Common words. Buttons say what happens: "Make smaller", "Show file", "Open folder", "Save changes". Tool names stay as plain labels (Converter, Optimizer, Enhancer, Archive Manager, Queue, History, Settings), each with a one-line plain description. Technical words appear only as small hints next to a plain name (for example "Quality" with hint "CRF 28").

## Traceability
- One window, no Advanced window or Dashboard → requirements Must have, assumptions 2 and 6.
- Main page: drop zone, 4 tiles, All tools from the start → Must have, assumption 5.
- Task screen with plain results and open All options → Must have, assumptions 7 and 8.
- Old tools as full restyled screens with own lists, Back at same place, drop on tool → Must have, assumption 7; blind-spot decisions.
- Settings as a dialog with all kept sections, sidebar-only options removed → Must have, assumption 14.
- Missing tool notice at point of use + status in Settings → Must have, assumption 9.
- Right-click small size, maximize shows all, already open to front, last size remembered → Must have and Should have, assumptions 10 and 11.
- In-page messages, no toasts, good results kept, Try again → Must have, assumption 12.
- Basic keyboard only; text size, theme and reduced motion still apply → assumption 13.
- Themes: 20 themes, Light/Dark, editor/import/export in Settings → Must have, assumption 3.
- Passwords never stored or logged; originals never overwritten → Must have, assumption 4.
