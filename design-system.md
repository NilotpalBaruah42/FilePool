# FilePool — Design System

Source: approved C3 · Craft hero screen on the canvas [FilePool redesign — simple window](/#artifact=01a2c7c7-641f-70c5-993d-ac6296ecc8c6).

## 1. Guiding rules
- Simple window: plain words, no format codes, paths or engine names.
- One decision per state: files → task → result → working → done.
- Advanced is one button away and lives in its own window.

## 2. Color tokens (light default)
| Token | Value | Role |
|---|---|---|
| `--fp-bg` | `#fffdf8` | App background (warm paper) |
| `--fp-surface` | `#ffffff` | Cards, tray, tiles, dialogs |
| `--fp-surface-2` | `#faf6ec` | Hover on tiles, subtle fills |
| `--fp-text` | `#1b1b1f` | Main text |
| `--fp-muted` | `#5d5d66` | Secondary text (contrast 6.3:1 on white) |
| `--fp-border` | `#ece7dc` | Hairline borders |
| `--fp-border-strong` | `#d6cec0` | Hover borders, input borders |
| `--fp-primary` | `#c2410c` | Primary action, Convert tile, focus ring |
| `--fp-primary-hover` | `#9a3412` | Hover on primary |
| `--fp-on-primary` | `#ffffff` | Text and icons on primary |
| `--fp-accent` | `#ffe8d6` | Icon boxes on light tiles |
| `--fp-success` | `#166534` | Done status |
| `--fp-warning` | `#92400e` | Notice text |
| `--fp-warning-bg` | `#fff4e5` | Notice panel fill |
| `--fp-error` | `#b91c1c` | Failed status |
| `--fp-error-bg` | `#fef2f2` | Failed row fill |

Contrast: body text ≥ 4.5:1. Lowercase orange shown on cream is the approved accent; white text on primary is 5.2:1.

## 3. Typography
Heading font: geometric sans (existing app font stack applies). Body: system sans.
| Style | Size / weight | Use |
|---|---|---|
| H1 | 30–34px / 800, letter-spacing -0.5px | Screen question ("What do you want to do?") |
| H2 | 22px / 700 | Dialog titles, result heading |
| H3 | 20–21px / 700 | Tile titles |
| Body | 16px / 400 | Supporting sentences |
| Small | 14px / 400–600 | File names, tile descriptions |
| Caption | 12px / 600, uppercase, letter-spacing 0.08em | Section labels ("YOUR FILES") |

## 4. Spacing, radius, elevation
- Spacing scale: 4, 8, 12, 16, 20, 24, 32, 40, 48.
- Radius: chips/buttons 12px, tray/inputs 16px, tiles 22px, icons 12px, pills 999px.
- Elevation: tiles and tray are flat with a hairline border. Shadow `0 1px 2px rgba(27,27,31,.05)` only on hover/popover/dialog.

## 5. Components
### Header
- Left: "FilePool" wordmark (H2, 800) + tagline "Files stay on this PC" (small, muted; hidden under 960px wide).
- Right: secondary small button "Advanced" with sliders icon. Opens the Advanced window.

### File tray
- White pill-cornered strip (radius 16, 1px border), padding 12×16, horizontal.
- Left: caption "YOUR FILES". Then chips: icon + file name (14px, 600) + small × (remove). Chip target height ≥ 40px.
- Right: secondary button "Add files" with plus icon.

### Task tile (grid of 4)
- Height 200–220px, radius 22, padding 24, stack: top row (icon box 44×44 + chevron) then title + one-line description.
- Convert tile is filled primary with white text; other three are white with hairline border and accent icon box.
- States: default, hover (surface-2 fill, border-strong, shadow sm, 1px lift), focus-visible (2px primary outline, offset 2px), active (no lift), disabled (opacity 45%, no pointer). Whole tile is a button.

### Buttons
- Primary: primary fill, on-primary text, radius 12, height 44px, padding 0 20px, 15px/600.
- Secondary: surface fill, 1px border-strong, text colour, same size; small variant 36px.
- Ghost/text link: muted or primary text, no border.
- Focus: 2px primary outline, offset 2px.

### Notice panel (missing tool / mixed list)
- Warning-bg fill, radius 16, padding 16–20, info icon, body copy (max 2 sentences), one primary action + optional secondary "Back".

### Progress
- Panel with tile title, "Working on 2 of 3 files" text, rounded progress bar (8px, primary on border), Cancel secondary button.

### Done
- Heading "N files ready." + sub "Saved next to your old files."
- Result rows: check icon (success) or x icon (error), file name, Open folder / Show file buttons; failed rows: plain reason + "Try again".
- Primary: "Show file" on the first result; secondary per row; bottom "Do more files" resets to S1.

### Password prompt (locked archive)
- Centered dialog card, radius 22, surface, shadow md, title "This file is locked", one password input, primary "Unlock", ghost "Cancel", plain error line under the field.

## 6. Motion
- 150ms ease for hover and state changes. Respect reduced motion: no lift or fade, only instant state change.

## 7. Accessibility
- All interactive elements are real buttons/inputs with visible focus ring.
- Target height ≥ 40px in the simple window.
- Status is shown with icon + text, never colour alone.
- Tiles are reached in DOM order: tray actions, 4 tiles, hint.

## 8. Advanced window
- Uses the existing app shell (sidebar + old workspaces) with the current theme CSS variables.
- It is a separate OS window. The simple window keeps its state when it opens or closes.
- New users get the new light look by default; themes remain in Advanced → Settings.
