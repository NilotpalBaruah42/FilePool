# FilePool — Requirements

## Summary
FilePool is an offline Windows app that converts, compresses, enhances and archives files. This redesign makes it usable for people who do not know file formats: one simple window with a drop zone and four plain tasks, and a second Advanced window that holds every old section and setting. Files never leave the computer.

## Problem framing

### Problem statement
A Windows user who does not know file formats needs a way to change, shrink, improve or zip files by saying what they want in plain words, because most file tools ask them to pick formats and settings they do not understand.

### Primary user snapshot
A student, office worker or small business owner on a Windows PC. They work offline, want the result fast, and worry that a wrong choice will break a file. They do not know what "codec", "bitrate" or "PDF" means and do not want to learn.

### Key scenarios
1. A photo is too big to send. The user drops it in FilePool, clicks "Make smaller", and gets a new file next to the old one.
2. A Word file must become a PDF. The user drops `memo.docx`, clicks Convert, and picks PDF. If LibreOffice is missing, a plain message explains it and one Install button helps.
3. A folder holds mixed files. FilePool does what it can and lists the files it could not change in plain words, with a Try again button.
4. The user zips some files to send them. They drop the files and click "Zip / Unzip".

### How might we
- Let a user finish a task without knowing any format name?
- Show only what matters now: the files, the action, the result?
- Explain a missing tool or a failed file in simple words, with one next step?
- Keep advanced needs out of sight without taking them away?

## Problem
The current app has 8 sidebar sections and many options (themes, engines, formats, presets, queue details). A first-time user does not know where to start or what to pick.

## Goals and success metrics
- A first-time user can finish a convert or compress task without opening the Advanced window and without reading a technical term.
- Success signals (to check by hand, not analytics — the app has no telemetry):
  - A new user finishes a task in a few clicks: drop file, pick task, pick result, done.
  - The main screen shows no format codes, engine names, paths or settings.
  - Every old section is still reachable in the Advanced window and still works.

## Users

### Primary user
Non-technical Windows user (student, office worker, small business owner). Offline. Wants the work done fast. Low confidence with file formats.

### Secondary users
Power users who want the old controls (themes, output folder, engine status, queue, history). They use the Advanced window.

### Roles and permissions
Single local user. No accounts, no network, no admin rights needed for normal tasks.

### Context of use
Windows desktop, mouse or touchpad, often in a hurry. May have no internet connection. May have no LibreOffice installed.

## Core jobs (ranked)
1. Convert a file to another format (for example Word to PDF, photo to JPG).
2. Make a file smaller.
3. Improve a photo or video (quality, size).
4. Zip files or unzip a folder.
5. Reach the old controls when needed (Advanced window).

## Scope

### Must have
- Main window: one drop zone and four plain tasks: Convert, Make smaller, Improve quality, Zip / Unzip.
- Plain words on the main screen: no technical terms, no paths, no settings.
- New files go next to the original files by default.
- Missing-tool message for Word, Excel and PowerPoint files (LibreOffice): plain explanation and one Install button.
- Mixed file lists: do what is possible, keep good results, list failed files in plain words with a Try again button.
- Advanced button that opens a separate OS window.
- Advanced window holds all old sections: Optimizer, Enhancer, Archive Manager, Queue, History, Settings, Engine status.
- New light look by default; the theme system and themes still work.

### Should have
- A clear Done state with "Show file" and "Open folder" buttons.
- Clear empty states ("Drop files here to start").

### Won't have (this version)
- Onboarding tour.
- Languages other than English.
- New conversion engines or formats.
- Accounts, cloud, telemetry.
- New backend features other than the second window.

## Content and data
- User files on the local disk (read and write next to the original by default).
- History, recent files and settings stored locally as today.
- Sensitive data: archive passwords are never stored or logged.
- All UI text is English and plain.

## Platform and integrations
- Windows desktop, Tauri 2 + React + TypeScript + Rust.
- Offline only. Bundled FFmpeg, FFprobe and 7-Zip. LibreOffice is optional and detected from the registry.
- Separate Advanced window is a new Tauri window in the same app.

## Constraints
- Keep the existing stack and architecture.
- Do not advertise conversions that are not tested.
- No UI redesign of the old Advanced sections beyond what is needed to open them in the new window.
- Keep the existing test suite green.

## Brand and tone
- Personality: calm, plain, helpful, quick.
- Must never feel: technical, cluttered, scary.
- References (liked / disliked): liked — a simple drop-and-go tool; disliked — settings-heavy "pro" utilities.
- Competitors: online file converters, built-in Windows tools.

## Lifecycle
- First use: open to the simple screen with an empty drop zone and four tasks.
- Returning use: same screen. History and queue live in the Advanced window.
- No accounts, no notifications.

## Edge cases and states
- Empty list: drop zone shows what to do.
- Unsupported file or target: plain message; file is not converted, others still go on.
- Mixed list: compatible files convert; skipped files are listed with the reason.
- Missing LibreOffice: plain message + Install button.
- Failed files: good results kept; failures listed with a Try again button.
- Advanced window closed and reopened: keeps working; main window stays open.

## Assumptions (signed off)
1. English only.
2. The Advanced window has all old sections, unchanged.
3. New files go next to the original; the user can change this in Advanced.
4. New light look by default; themes stay in Advanced.
5. No new backend features, except a second window.
6. No onboarding tour in this version.

## Open questions
None.

## Decision log
| Decision | Options considered | Chosen | Why |
|---|---|---|---|
| Advanced location | Separate OS window / same window / modal | Separate OS window | User choice; keeps main screen clean |
| Main screen | One drop zone + 4 plain tasks / sidebar with hidden items | One drop zone + 4 plain tasks | User choice; simplest start |
| Simple tasks | All 4 / Convert only / Convert + Zip | All 4 plain tasks | User choice; covers main jobs |
| Advanced content | All old sections / Settings only / subset | All old sections | User choice; no features lost |
| Default look | Current default theme / new light / new dark | New light look by default | User choice; plain and bright |
| Output place | Same folder / Downloads / ask | Same folder as the file | User choice; no extra step |
| Missing tool | Message + Install button / message only / Advanced only | Plain message + Install button | User choice; one next step |
| Failed files | Keep good results + list failures / stop all | Keep good results + list failures | User choice; work is not lost |
| Words | Plain everywhere / plain + technical | Plain words everywhere | User choice; non-technical users |
