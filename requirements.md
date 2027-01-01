# FilePool — Requirements

## Summary
FilePool is an offline Windows app that converts, compresses, enhances and archives files. This version has one window only. The old Advanced window and its sidebar are removed. The window keeps the plain start — drop files, pick one of four plain tasks, pick a result, done — and also shows every old Advanced tool and setting, one click away on the same screen. Files never leave the computer.

## Problem framing

### Problem statement
A Windows user who does not know file formats needs one window that finishes a file job in plain words and still keeps every control one click away, because today the full controls live in a separate Advanced window that feels like another app.

### Primary user snapshot
A student, office worker or small business owner on Windows, offline and in a hurry, with low confidence in file formats. Power users are the same people when they want exact control. They work on a Windows PC with mouse or touchpad. They may not have LibreOffice installed.

### Key scenarios
1. A photo is too big to send. The user drops it in FilePool, clicks "Make smaller", picks a plain choice, and gets a new file next to the old one.
2. A Word file must become a PDF. The user drops `memo.docx`, clicks Convert, and picks PDF. If LibreOffice is missing, a plain message explains it and one Download button helps.
3. A power user wants exact quality. They open Optimizer from All tools, set "Quality" (small hint "CRF 28") and click Start.
4. A folder holds mixed files. FilePool does what it can, keeps the good results, and lists failed files in plain words with a Try again button.
5. The user right-clicks a photo in Explorer. FilePool opens at small quick size with "Make smaller" ready. Maximize shows the whole page with all tools. Settings opens over the window to change theme or output folder.

### How might we
- Keep the 3-step plain flow while keeping every control one click away on the same screen?
- Show all tools from the start without crowding the first step?
- Name every control in plain words and still show its exact value?
- Make the old tool screens feel like one app with the plain task flow?
- Keep right-click quick work inside the one window?

## Problem
The old app splits work in two: a simple window with 4 plain tasks, and a separate Advanced window with a sidebar and 8 sections (Dashboard, Converter, Optimizer, Enhancer, Archive Manager, Queue, History, Settings). Users must switch to a second window to change an option or see history. Features feel hidden.

## Goals and success metrics
- A first-time user can finish a convert, shrink, improve or zip task without reading a technical term.
- Every old Advanced feature is one click away in the same window, with nothing hidden.
- Success signals (checked by hand, no telemetry):
  - The main page shows the drop zone, 4 plain tiles and the All tools area.
  - Every old tool screen opens from All tools in one click, in the same window.
  - The old Advanced window, its sidebar and the "Advanced" button no longer exist.

## Users

### Primary user
Non-technical Windows user (student, office worker, small business owner). Offline. Wants the work done fast. Low confidence with file formats.

### Secondary users
Power users who want the exact controls (presets, quality, scale, bitrate, archive limits, output folder, engine paths, history, queue). They use the same plain task flow and the old tools in All tools.

### Roles and permissions
Single local user. No accounts, no network, no admin rights needed for normal tasks.

### Context of use
Windows desktop, mouse or touchpad, often in a hurry. May have no internet connection. May have no LibreOffice, FFmpeg or 7-Zip.

## Core jobs (ranked)
1. Convert a file to another format (for example Word to PDF, photo to JPG).
2. Make a file smaller.
3. Improve a photo or video (quality, size, padding).
4. Zip files or unzip a folder, including password-protected archives.
5. Reach the exact controls, queue, history and settings in one click.

## Scope

### Must have
- One window only. Remove the old Advanced window, the old sidebar app, the simple/advanced mode switch and the "Advanced" button.
- Main page: drop zone, 4 plain tiles (Convert, Make smaller, Improve quality, Zip / Unzip), and a visible **All tools** area with Converter, Optimizer, Enhancer, Archive Manager, Queue, History and Settings. All show from the start, before files are added.
- A plain task tile opens the task screen: plain result choices, Start, Back, and a visible **All options** part with every control of that job on the top list.
- Old tools open as full screens in the same window, with a Back button that returns to the main page at the same scroll and files.
- Old tools keep every control and function (Converter targets and output folder; Optimizer presets and custom values; Enhancer quality, size target and padding; Archive create, extract, browse and test; Queue pause, cancel, retry, clear; History search, filter, export CSV, clear; all Settings sections except sidebar-only ones).
- Plain names with short help on all screens, including old tools. Technical values show as small hints (for example "Quality" with hint "CRF 28").
- Settings opens as a large dialog over the window. All kept sections stay: General (without default workspace), Appearance, Themes (picker, editor, import, export), Typography, File Handling, Conversion, Compression, Enhancement, Archive Management, Processing Engine, Windows Integration, Privacy & Security, Storage & Temporary Files, About. Layout loses sidebar and card/table options.
- File lists: plain tasks use the top file list. "All options" shows every control of that job on the top list. Opening an old tool from there moves the top list into that tool. Otherwise each tool keeps its own list. Files dropped on a tool screen go to that tool's list.
- Missing tools (LibreOffice, FFmpeg, 7-Zip) show a plain notice with one action where they are needed. Full engine status, paths and recheck stay in Settings.
- Right-click actions open the same window at small quick size with the task ready. Maximize is allowed and shows the whole page. Normal launch opens large enough to show the tiles and the start of All tools. If the window is already open, it comes to front with the file and task.
- Plain messages inside the page, no floating toasts. Good results are kept; failed files get a plain reason and Try again.
- Warm light look by default; 20 themes with Light and Dark stay behind the header Theme button. Theme editor, import and export stay in Settings.
- Originals are never overwritten. Archive passwords are never stored or logged.

### Should have
- Normal launch remembers its last window size. Right-click always starts at the small quick size.
- Locked archives ask for the password only when needed, in a plain dialog.

### Won't have (this version)
- Separate Advanced window or second window of any kind.
- Old Dashboard screen.
- Sidebar-only settings (default workspace on start, sidebar show/hide/collapse/width/order, card/table layout, Dashboard widget toggles).
- Floating toasts.
- Full keyboard navigation and screen-reader labels (basic keyboard support only).
- Onboarding tour, other languages, new engines or formats, accounts, cloud, telemetry.

## Content and data
- User files on the local disk. New files go next to the original by default, or into the chosen output folder.
- History, recent files, queue and settings stay local as today. Sidebar-only settings are removed from the saved settings file.
- Sensitive data: archive passwords are never stored or logged.
- All UI text is English and plain.

## Platform and integrations
- Windows desktop, Tauri 2 + React + TypeScript + Rust. One app window.
- Offline only. No bundled FFmpeg, FFprobe or 7-Zip. Tools come from the user's install, settings, PATH or the `tools` folder. LibreOffice is optional and detected from the registry.
- Explorer right-click menu entries stay, as today.

## Constraints
- Keep the existing stack and architecture.
- Keep all existing tool functions; no new engines or formats.
- Do not advertise conversions that are not tested.
- Restyle old tool screens to the new look, but keep their controls and behaviour.
- Keep the existing test suite green.
- Use the approved design system (warm paper, orange primary, tiles radius 22, plain words).

## Brand and tone
- Personality: calm, plain, helpful, quick.
- Must never feel: technical, cluttered, scary, or like two apps.
- References (liked / disliked): liked — a simple drop-and-go tool with full control one click away; disliked — settings-heavy "pro" utilities and hidden advanced modes.
- Competitors: online file converters, built-in Windows tools.

## Lifecycle
- First use: one main page with drop zone, 4 tiles and All tools.
- Returning use: same page. History, queue and every control are one click away.
- Normal launch remembers the last window size. Right-click starts small each time.
- No accounts, no notifications.

## Edge cases and states
- Empty list: drop zone shows what to do; tiles wait for files.
- Empty queue and empty history: plain empty message with a hint to start a task.
- Unsupported file or target: plain message; the file is skipped, others still go on.
- Mixed list: compatible files run; skipped files are listed with the reason.
- Missing LibreOffice, FFmpeg or 7-Zip: plain notice and one action at the point of use; other files still run.
- Failed files: good results are kept; failures show a plain reason and Try again.
- Locked archive: password dialog only when needed; wrong password shows a plain retry message.
- Old tool open and files dropped: files go to that tool's list.
- Already open on right-click: same window comes to front with the file and task.
- Long file lists: the tray and lists scroll; nothing is cut.
- Failed save of settings: plain message in the dialog; changes stay in the dialog so the user can try again.
- Back from a tool: same scroll position and files on the main page.

## Assumptions (signed off)
1. English only.
2. One window only. Old Advanced window, old sidebar app, mode switch and "Advanced" button are removed.
3. Warm light look is the default. 20 themes with Light and Dark stay behind the header Theme button. Theme editor, import and export stay in Settings.
4. Files never leave the PC. No accounts, no network, no telemetry. Passwords are never saved or logged. Originals are never overwritten.
5. Main page: drop zone, 4 plain tiles, and a visible All tools area with Converter, Optimizer, Enhancer, Archive Manager, Queue, History, Settings. All show from the start.
6. Old tools open as full screens in the same window. Back returns to the main page at the same scroll and files. Settings opens as a large dialog over the window. Queue and History are screens like the tools. Old Dashboard is removed.
7. Plain tasks use the top file list. "All options" shows every control of that job on the top list. Opening an old tool from there moves the top list into that tool. Otherwise each tool keeps its own list. Files dropped on a tool screen go to that tool's list.
8. Old tools keep every control and function, restyled to the new look, with plain names and short help. Technical values show as small hints.
9. Missing tools show a plain notice with one action where they are needed. Full engine status, paths and recheck stay in Settings.
10. Right-click opens the same window at small quick size with the task ready. Maximize is allowed and shows the whole page. Normal launch opens large enough to show the tiles and the start of All tools. If the window is already open, it comes to front with the file and task.
11. Normal launch remembers its last window size. Right-click always starts at the small quick size.
12. Messages show inside the page. No floating toasts. Good results are kept; failed files get a plain reason and Try again.
13. Basic keyboard support only: dialogs and forms work with keyboard. Full keyboard navigation and screen-reader labels are not in this version. Text size, theme and reduced motion settings still apply.
14. Sidebar-only settings are removed from Settings and from the saved settings file: default workspace on start, sidebar show/hide/collapse/width/order, card/table layout, Dashboard widget toggles.
15. No new engines, formats or onboarding tour. Queue logic, history storage and file handling keep working as today.

## Open questions
None.

## Decision log
| Decision | Options considered | Chosen | Why |
|---|---|---|---|
| Requirements | Reopen phase 1 / go to UX / go to UI | Reopen phase 1 | User choice; the change reverses the two-window decision |
| Main screen layout | Task flow first + All tools below / one page from start / tabs | Task flow first, All tools below | User choice; keeps the plain start and shows every tool |
| No hidden features | All controls open / always one click away / everything on screen at once | Always one click away | User choice; plain start stays clean, nothing is hidden |
| Words on screen | Plain name + short help / plain + technical name / old labels | Plain name + short help | User choice; non-technical users; exact value as a small hint |
| Old settings | Keep all, drop sidebar-only / keep every setting / everyday only | Keep all, drop sidebar-only | User choice; no feature loss, no dead controls |
| Right-click window | Normal size / small quick size, can maximize / old locked small | Same window, small quick size | User choice; quick work stays, maximize shows all |
| File lists | One shared list / shared for tasks only / separate per tool | Separate per tool | User choice; each tool keeps its own list |
| Top drop list | Separate top list / moves into the tool it opens | Moves into the tool it opens | User choice; files are not trapped in the top list |
| Plain tasks vs old tools | Plain task quick route + tool full control / merged / panels below | Quick route + full control | User choice; both simple and complete |
| Settings | Full page / bottom panel / dialog over window | Dialog over the window | User choice; settings stay over the work |
| Small right-click window content | Task flow, maximize shows all / full page with scroll | Task flow, maximize shows all | User choice |
| Normal window size | Large enough for tiles + start of All tools / current size / maximized | Large enough for tiles + start of All tools | User choice; main page shows all tools |
| Plain-word scope | All screens / tasks only | All screens, technical value as small hint | User choice; one voice across the app |
| Old Dashboard | Remove / keep as Overview | Remove | User choice; its links live in tiles and All tools |
| Missing tool notice | Point of use + Settings / strip on main page / Settings only | Point of use + full status in Settings | User choice; help where it is needed |
| All tools on first screen | Show from start / after files | Show from start | User choice; no hidden features |
| Old tool look | Restyle to new look / keep old panels | Restyle to new look | User choice; one app, not two |
| Back from tool | Same scroll and files / top of page | Same scroll and files | User choice; no lost place |
| Drop on tool screen | Open tool's list / top list + main page | Open tool's list | User choice |
| Messages | In page / toasts / both | In page | User choice; message stays near its cause |
| Keyboard and screen reader | Full / basic keyboard only | Basic keyboard only | User choice; dialogs and forms only this version |
| Obsolete settings | Remove / keep hidden | Remove | User choice; no dead controls |
| Already open on right-click | Same window to front / second window | Same window to front | User choice; one window only |
