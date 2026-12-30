# FilePool — UX Brief

## Problem framing
**Problem statement:** A Windows user who does not know file formats needs a way to change, shrink, improve or zip files by saying what they want in plain words, because most file tools ask them to pick formats and settings they do not understand.

**Primary user:** A student, office worker or small business owner on a Windows PC. They work offline, want the result fast, and worry that a wrong choice will break a file. They do not know technical format words and do not want to learn.

**Scenarios:** shrink a big photo; turn a Word file into a PDF; handle a folder of mixed files; zip files to send.

## Chosen concept
**A · The file asks first** (no recommended "Best choice" mark).
Mental model: drop a file, then pick from the few plain choices that fit this file. The simple window has a drop zone and 4 plain tasks: Convert, Make smaller, Improve quality, Zip / Unzip. A separate Advanced window holds all old sections unchanged.

### Rejected concepts
- **B · Four doors** (pick a task first, then add files): closer to the old app, extra step before files, less clear value. Lost because it adds a step and looks like a smaller old app.
- **C · One question at a time** (guided helper): good for day 1, slow and heavy for repeat use. Lost because repeat users pay in clicks.
- **A + Best choice**: a marked default result. Lost because the user chose A alone.

## User journey map
| Stage | Goal | Actions | Pains | Opportunities |
|---|---|---|---|---|
| Open app | Start | Open FilePool | Unsure what it does | One line: "Drop files here. Pick what you want." |
| Add files | Put files in | Drop on window or Browse | Drag may be new | Whole window is a drop zone; Browse button |
| Pick task | Say what they want | Click one of 4 plain cards | Fear of wrong card | Show only tasks that fit these files |
| Pick result | Choose output | Click a plain result card | Format names confuse | Plain names from tested capabilities |
| Run | Finish | Click Start, watch progress | Long tasks worry | "Working on 2 of 3 files" + Cancel |
| Done | Get the file | Show file / Open folder / Do more | Where is my file? | "Saved next to your file"; result list + failures |
| Advanced | Change a setting | Click Advanced → second window | Complexity fear | Old sections unchanged; close returns to same state |

## User flows
### Convert
1. Drop or Browse files (any area of the window accepts drops).
2. Files show in a plain list: name, type word, size, remove button.
3. Click **Convert**. Step cards show if some files cannot convert: "Skipped: video → .MP3".
4. Pick a plain result from the tested capabilities (for example "PDF document", "JPG photo").
5. Click **Convert 1 of 2 files** (or "Convert N files").
6. Progress shows "Working on 2 of 3 files" and Cancel.
7. Done: "3 files ready. Saved next to your file." Each result has Show file and Open folder. Failed rows show a plain reason and Try again.
8. Alternative: missing LibreOffice for Word/Excel/PowerPoint files → plain notice + Install button; other files still convert.
9. Alternative: no valid target → plain message; nothing runs.

### Make smaller
1. Drop files → click **Make smaller**.
2. No options; Start uses the default preset (change in Advanced).
3. Progress → Done.

### Improve quality
1. Drop photos or videos → click **Improve quality**.
2. Show only plain choices that tested capabilities support.
3. Start → progress → Done. If no safe option exists for a file type, the task is hidden for those files.

### Zip / Unzip
1. Drop files, folders or archives.
2. The task card reads "Zip these files" or "Unzip these files" (by file type); default archive is .zip.
3. Locked archive: ask for the password only when needed; never store or log it.
4. Start → progress → Done.

### Advanced (all flows)
1. Click **Advanced** in the header → a second OS window opens.
2. The simple window stays open and keeps its files and state.
3. Advanced window has old sidebar: Optimizer, Enhancer, Archive Manager, Queue, History, Settings (engines, themes, output folder).
4. Close the Advanced window → simple window is unchanged.

## Information architecture
- **Simple window** (no sidebar): header (FilePool, Advanced button) → drop zone → 4 task cards → file list → task panel (result choices, Start) → result state.
- **Advanced window**: old sidebar and sections as today (Dashboard and Converter are replaced by the simple window).

## Screen inventory
| # | Screen / state | Purpose | Primary action | Secondary | Key / Supporting |
|---|---|---|---|---|---|
| S1 | Home, no files | Start | Drop or Browse files | Nothing yet; Advanced | **Key (hero context)** |
| S2 | Files added | Pick the task | One of 4 task cards | Add more, Clear, remove file, Advanced | **Key (hero)** |
| S3 | Task result choices | Pick the output | Start / Convert N files | Back, remove file | **Key** |
| S4 | Missing tool notice | Explain and fix | Install | Convert other files, Back | Supporting |
| S5 | Working | Show progress | Cancel | — | Supporting |
| S6 | Done | Get the file | Show file | Open folder, Try again, Do more files | **Key** |
| S7 | Locked file | Ask password | Unlock | Cancel | Supporting |
| A1 | Advanced · Optimizer | Old optimizer controls | As today | — | Supporting |
| A2 | Advanced · Enhancer | Old enhancer controls | As today | — | Supporting |
| A3 | Advanced · Archive Manager | Zip/unzip controls, password, names | As today | — | Supporting |
| A4 | Advanced · Queue | Task list details | As today | — | Supporting |
| A5 | Advanced · History | Past tasks | As today | — | Supporting |
| A6 | Advanced · Settings | Themes, output folder, engines | Save | — | Supporting |

### States per simple screen
- **S1:** empty state only (first-time and returning are the same).
- **S2:** list of files; tasks disabled/dimmed or hidden when they do not fit.
- **S3:** valid target selected or none; skipped files listed; Start disabled until a target is chosen.
- **S4:** tool missing only.
- **S5:** 0–100% progress, current file name.
- **S6:** all done / some failed / all failed.
- **S7:** wrong password shows a plain retry message.

## Hero screen
**S2 — the main window with files and the 4 task cards.** Every job passes through it and it sets the plain language.

## UX principles
1. One step at a time: files → task → result → done.
2. Plain words only in the simple window. No format codes, paths or engine names.
3. Show only choices that fit the files.
4. Never lose work: keep good results; give each failure a plain reason and one next step.
5. Advanced is one click away and never in the way: separate window, old sections unchanged.

## Voice and tone
Short, active sentences. Common words. Buttons say what happens: "Make smaller", "Show file", "Open folder". No jargon in the simple window.

## Traceability
- Drop zone + 4 tasks → requirements Must have.
- Plain results from tested capabilities → "do not advertise untested conversions".
- Missing tool notice + Install button → Must have (LibreOffice).
- Mixed lists and failures → Must have; Should have Done state.
- Advanced window with all old sections → Must have; two-window decision.
- Light default with themes in Advanced → Must have and assumption 4.
