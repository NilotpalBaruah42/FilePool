# FilePool — Design Brief (handoff for UI phase)

## Product and problem
FilePool is an offline Windows app that converts, compresses, improves and zips files. **Problem:** A Windows user who does not know file formats needs a way to change, shrink, improve or zip files by saying what they want in plain words, because most file tools ask them to pick formats and settings they do not understand.

## Primary user and context
Student, office worker or small business owner on Windows. Offline, in a hurry, low confidence with formats. Mouse or touchpad. May not have LibreOffice. No accounts, no telemetry.

## Chosen concept and mental model
**A · The file asks first.** Drop files; the simple window shows plain tasks that fit them; pick a plain result; done. One simple main window plus a **separate Advanced OS window** with all old sections. No "Best choice" mark.

## Condensed flows
- **Convert:** drop/browse → files listed → Convert → plain result cards (only tested targets; skipped files listed as "Skipped: video → .MP3") → button "Convert N of M files" → progress → Done ("Saved next to your file", Show file / Open folder, failures with reason + Try again). Missing LibreOffice → plain notice + Install button, other files still convert.
- **Make smaller:** drop → Make smaller → Start (default preset; change in Advanced) → progress → Done.
- **Improve quality:** drop photos/videos → Improve quality → plain choices only if tested capabilities support them → Start → Done.
- **Zip / Unzip:** drop files/folders/archives → card reads "Zip these files" or "Unzip these files" → password asked only for locked files (never stored) → Start → Done.
- **Advanced:** header button opens a second OS window; simple window keeps its state; close and return.

## Navigation model
- **Simple window:** no sidebar. Header with FilePool name and small **Advanced** button. Body: drop zone, 4 task cards (Convert, Make smaller, Improve quality, Zip / Unzip), file list, task panel, result state. All in one screen with states S1–S7.
- **Advanced window:** old sidebar (Optimizer, Enhancer, Archive Manager, Queue, History, Settings).
- Whole simple window accepts drag-and-drop.

## Screen inventory (journey order)
| # | Screen / state | Primary action | Content priority | Kind |
|---|---|---|---|---|
| S1 | Home, no files | Drop or Browse files | One-line promise → drop zone → 4 task cards (dimmed) | **Key** |
| S2 | Files added (hero) | Pick one of 4 task cards | File list (name, type word, size, remove) → 4 task cards → add more / clear | **Key** |
| S3 | Task result choices | Start | Chosen task → plain result cards → skipped files note → Start (shows count) → Back | **Key** |
| S4 | Missing tool notice | Install | Why + which file type → Install button → continue with other files | Supporting |
| S5 | Working | Cancel | Progress + "Working on 2 of 3 files" | Supporting |
| S6 | Done | Show file | "N files ready. Saved next to your file." → result rows (Show file, Open folder) → failed rows (reason, Try again) → Do more files | **Key** |
| S7 | Locked file | Unlock | Plain password prompt + retry message | Supporting |
| A1–A6 | Advanced window sections | As today | Old layout unchanged | Supporting |

## Hero screen
**S2 — main window with files and 4 task cards.** Design this first; it sets the language for S1, S3 and S6.

## UX principles
1. One step at a time: files → task → result → done.
2. Plain words only in the simple window (no format codes, paths, engine names).
3. Show only choices that fit the files.
4. Never lose work: keep good results; each failure gets a plain reason and one next step.
5. Advanced is one click away and never in the way.

## Brand and tone
- Personality: calm, plain, helpful, quick.
- Must never feel: technical, cluttered, scary.
- Liked: simple drop-and-go tools. Disliked: settings-heavy "pro" utilities.
- Competitors: online converters, Windows built-in tools.
- Default look: **new light look by default**; existing theme system and themes stay, managed in Advanced → Settings.

## Platform and accessibility
- Tauri 2 desktop app, Windows, fixed window resizable; no mobile.
- Keyboard usable (focus states, Enter/Space on cards, Esc cancels dialogs).
- Readable text sizes from the existing typography settings; respect reduced motion.
- No color-only meaning (icons/text with status).
- Existing theme CSS variables stay so themes still work.

## Must-haves vs. won't-haves
**Must:** drop zone + 4 plain tasks; plain words; results next to original; LibreOffice notice + Install button; mixed lists keep good results and list failures with Try again; Advanced button opens second OS window with all old sections; light default + themes still work. **Won't:** onboarding tour, other languages, new engines/formats, accounts, cloud, telemetry, new backend features (except the second window).

## Constraints for implementation
- Keep architecture; add a Tauri second window for Advanced.
- Do not show untested conversions. Plain result choices come from backend capabilities.
- Do not redesign old Advanced sections beyond moving them into the new window.
- Keep existing tests green; build with `npm run build`, test with `npx vitest run` and `cargo test --lib`.
