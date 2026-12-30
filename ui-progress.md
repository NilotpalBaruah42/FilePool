# FilePool redesign — UI progress

- Design canvas: http://localhost/artifact=01a2c7c7-641f-70c5-993d-ac6296ecc8c6 (Freebuff artifact "FilePool redesign — simple window")
- Design system: design-system.md + design-tokens.json (locked from C3 · Craft)
- Current round: Round 5 · Rollout in code (simple window built and checked in the running dev app)
- Picks so far:
  - Phase 1 requirements.md — approved
  - Phase 2 ux-brief.md, design-brief.md — approved; concept A "The file asks first", no "Best choice" mark
  - Phase 3 Round 1 — direction C · Tiles picked (A · Desk, B · Flow rejected)
  - Phase 3 Round 2 — variation C3 · Craft picked (C1 · Focus, C2 · Push rejected)
  - Phase 3 Round 3 — all 7 critique fixes approved for C3 · Craft
  - Phase 3 Round 4 — design system locked: warm paper background #fffdf8, primary #c2410c, tiles radius 22, plain tasks + plain result choices
  - Phase 3 Round 5 — implemented in code:
    - `src/simple/SimpleApp.tsx` + `src/simple/simple.css`: simple main window with states S1 empty, S2 files + tiles, S3 task + plain results, missing tool notice + install button, S5 working, S6 done, S7 password dialog
    - `src-tauri/src/commands.rs` + `src/api/client.ts`: `open_advanced_window` opens the separate OS window labelled "advanced"
    - `src/main.tsx`: the "advanced" window renders the old app (sidebar + all old sections); the main window renders SimpleApp
    - `src-tauri/capabilities/default.json`: dialog permission also for the "advanced" window
    - `src/utils.ts`: `plainTargetLabel`
- Checked in the running app: empty state, hero tiles with real files (m1.docx, m2.docx), Done screen after a real conversion (2 files ready, outputs m1 (1).pdf and m2 (1).pdf), Advanced second window opens with the old sidebar app.
- Not viewed in the window: task/result screen S3, missing tool notice S4, working S5, password dialog S7. Covered by build and tests only.
