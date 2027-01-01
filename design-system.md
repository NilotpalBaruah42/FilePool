# FilePool — Design System

Source: approved C3 · Craft hero screen, published as the [FilePool design system](/#artifact=01a2cbff-6bd4-74a9-8d2b-176f936d392d) artifact and the [FilePool — one window redesign](/#artifact=01a2cbe1-377a-7735-8b03-d65c8ba007af) canvas. Tokens also live in `design-tokens.json`.

## 1. Guiding rules
- One window. Main page shows the drop zone or file tray, 4 task tiles, and All tools (2 groups: Change files, Track and set up). All tools is always visible.
- Plain words lead. Technical values are small hints under plain names (for example "Quality" with hint "CRF 28").
- Every tool and Settings is one click away. No sidebar, no hidden menus, no collapsed "Advanced" boxes.
- Messages show inside the page near their cause; no floating toasts.
- Old tool screens use the same tokens in a denser layout. Back returns to the main page at the same scroll and files.

## 2. Color tokens
| Token | Value | Role |
|---|---|---|
| `--fp-bg` | `#fffdf8` | Warm paper background |
| `--fp-surface` | `#ffffff` | Tiles, cards, tray, dialogs |
| `--fp-surface-2` | `#faf6ec` | Chips, subtle fills, hover on tiles |
| `--fp-text` | `#1b1b1f` | Main text |
| `--fp-muted` | `#5d5d66` | Secondary text, help lines, captions (6.3:1 on white) |
| `--fp-border` | `#ece7dc` | Hairline borders |
| `--fp-border-strong` | `#d6cec0` | Input borders, secondary buttons |
| `--fp-primary` | `#c2410c` | Primary action, Convert tile, focus ring |
| `--fp-primary-hover` | `#9a3412` | Hover on primary; small orange text on `primary-soft` |
| `--fp-on-primary` | `#ffffff` | Text and icons on primary (5.2:1) |
| `--fp-primary-soft` | `#ffe8d6` | Icon boxes on light tiles, selected choice fill |
| `--fp-on-primary-soft` | `#ffffff33` | Icon box on the orange tile |
| `--fp-on-primary-muted` | `#ffedd5` | Description text on the orange tile |
| `--fp-success` | `#166534` | Done state |
| `--fp-warning` | `#92400e` | Warning notice text |
| `--fp-warning-bg` | `#fff4e5` | Warning notice fill |
| `--fp-error` | `#b91c1c` | Failed state, danger text |
| `--fp-error-bg` | `#fef2f2` | Failed row fill, danger button |
| `--fp-scrim` | `#1b1b1f66` | Dialog backdrop |

Rules: body text passes 4.5:1. Small orange text (for example a count pill) uses `primary-hover` on `primary-soft`. On the orange tile, body copy uses `on-primary` or `on-primary-muted` only. Status is never color-only: add icon and words.

## 3. Typography
Heading font: geometric sans. Body font: system sans. The user's typography settings scale the base; use relative sizes and let text wrap.
| Style | Size / weight / line height | Use |
|---|---|---|
| Display | 44 / 800 / 1.1, tracking -0.5 | Empty-state question on M1 |
| Heading | 32 / 800 / 1.15 | Main page question "What do you want to do?", dialog titles |
| Title | 20 / 700 / 1.25 | Task tile titles, tool screen titles |
| Body | 16 / 400 / 1.5 | Subtitles, help text in dialogs |
| Small | 14 / 400–700 / 1.4 | Buttons, card names, descriptions |
| Help (13) | 13 / 400 / 1.4, muted | Card descriptions, hints under fields |
| Meta | 12 / 600 / 1.3, tracking 0.8, uppercase, muted | Section captions ("YOUR FILES", "ALL TOOLS", "CHANGE FILES") |

## 4. Spacing, radius, elevation
- Spacing scale: 4, 8, 12, 16, 20, 24, 32, 40, 48. Use multiples of 4.
- Radius: buttons/inputs 12, tray 16, cards and notices 16, task tiles 20, dialogs 20, chips 999, icon boxes 12.
- Elevation: flat with hairline border is the default. Shadow `0 1px 2px rgba(27,27,31,.06)` on hover; dialogs use `0 12px 32px rgba(27,27,31,.18)` over the scrim.
- 4-column task grid; All tools grid is 4 columns for Change files and 3 for Track and set up, both wrap to 2 columns under 1080px. Cards use `min-height`, never a fixed height, so larger text sizes and long names do not clip.

## 5. Core components
### Header
- Left: "FilePool" wordmark (20/800) + tagline "Files stay on this PC" (small, muted; hidden under 960px).
- Right: secondary small button "Theme" with sun icon. Opens the Theme dialog. No Advanced button.

### File tray
- Surface strip, radius 16, 1px border, padding 10×14 (compact) or 12×16.
- Left: caption "YOUR FILES". Chips: file icon + name (14/600) + size (meta, muted) + remove ×.
- Remove × sits in a 28×28 hit box with radius 999 and hover fill `surface-2`.
- Right: secondary small button "Add files" with plus icon.

### Task tile (4 in a row)
- Horizontal card: padding 18, radius 20, `min-height` 116, gap 14. Icon box 44×44 radius 12; title Title; description Small; chevron-right 18.
- Convert tile is filled `primary` with `on-primary` text and `on-primary-soft` icon box. The other three are `surface` with a 1px `border` and `primary-soft` icon box.
- States: default; hover (`surface-2` fill, `border-strong`, sm shadow, 1px lift); focus-visible (2px primary outline, offset 2px); active (no lift); disabled for unfitting files (opacity 45%, but tile stays visible with a plain one-line reason).

### Tool card
- Group 1 (Change files): vertical card, `surface`, 1px border, radius 16, padding 14×16, `min-height` 96: icon 18 primary, name 14/700, description Help.
- Group 2 (Track and set up): horizontal row card, `min-height` 76, gap 12: icon 18 primary, name 14/700, description Help, chevron-right 16. Settings uses a gear icon; Queue uses play; History uses clock.
- Group captions are Meta style with a hairline rule filling the remaining width.
- States: hover (`surface-2`), focus-visible ring, pressed. Whole card is a button.

### Buttons
- Primary: `primary` fill, `on-primary` text, radius 12, padding 12×20, height 44 (large 48). One primary per view.
- Secondary: `surface` fill, 1px `border-strong`, `text` color, same padding; small variant 8×14, height 36.
- Ghost: text only, `muted` or `primary` text, padding 8×12.
- Danger: `error-bg` fill, `error` text, radius 12.
- Focus: 2px primary outline, offset 2px. Disabled: opacity 45%, no pointer.

### Inputs and choices
- Text/number/select: label Small 600 above; field `surface`, 1px `border-strong`, radius 12, padding 10×12; help line Help style under it; error line `error` under it.
- Plain result / preset / mode choice: card radius 16, padding 14×16, 1px `border-strong`, name 14/700 + extension or hint Help. Picked: `primary-soft` fill, 2px `primary` border, check icon at right. Focus ring as buttons.
- Sliders and steppers: primary accent, value shown as a small hint next to the plain label.
- Checkbox/toggle: label plain; a one-line Help explains what changes.

### Notice panel (missing tool, skipped files, failed save)
- `warning-bg` fill, radius 16, padding 12×16, icon (zap/download/lock) in `warning`, text Small in `warning`, then one primary action (for example "Download LibreOffice") and a secondary "Check again". Error notices use `error-bg` and `error`.
- Never a floating toast. Never auto-hide.

### Progress panel (working state)
- Panel with task title, line "Working on file 2 of 3…", rounded progress bar (8px, `primary` on `border`), Cancel secondary button. Respect reduced motion (no shimmer).

### Done screen
- Heading "3 files ready." + sub "Saved next to your old files." Result rows: `check-circle` in `success` or `x` in `error`, file name, Show file (primary on first row) and Open folder secondary; failed rows show a plain reason and "Try again". Bottom: "Do more files" secondary.
- Failed rows use `error-bg` fill with 1px `border`.

### Dialog (Settings, Theme, Password, Confirm)
- Backdrop `scrim`. Dialog card `surface`, radius 20, padding 24, shadow lg. Width: Settings 960×680, Theme 720, Password 420, Confirm 400.
- Title Heading; body copy Body; actions right-aligned at the bottom: primary + ghost Cancel. Esc closes.
- Settings: left section list (14 sections, 14/600, picked item `primary-soft` with `primary` text), right content area with field rows (label + Help + control), footer with "Save changes" (primary) and "Cancel" (ghost), unsaved dot/line.
- Theme: Light/Dark toggle plus grid of 20 theme cards with color swatches; selecting saves at once; Close button.

### Old tool screens (dense variants)
- Same header and tokens, with a Back button (ghost, arrow-left) at the top left, Title + one-line Help, then the tool's own file tray and content.
- Panels: `surface`, radius 16, 1px `border`, padding 16–20. Tabs (for example Create / Extract / Browse and test) are visible choice chips, picked = `primary-soft` + `primary` border.
- Tables and lists: row height 44 minimum, 14px text, hairline `border` row dividers, muted meta. No zebra fill.
- Toolbar actions: secondary small buttons; one primary action (Start / Save changes) per screen.
- Empty states: centered icon 28 in `muted`, one plain sentence, one secondary action.

## 6. Motion
- 150ms ease for hover and state changes. Reduced motion: instant state change only, no lift, fade or bar animation.

## 7. Accessibility
- Text contrast at least 4.5:1; 3:1 for 24px+ or bold 18.66px+. Use tokens only.
- Interactive targets: task tiles and cards are large; chip remove × is 28×28; small buttons are 36px tall. Dialogs and forms work with Tab, Enter and Esc.
- Do not use color alone for status. Focus ring visible on every control.
- Text size, theme and reduced motion settings apply to all screens, including old tool screens.

## 8. Usage quick guide
- Do: put the question and the primary action first; keep one filled orange button per view; use plain verbs ("Make smaller", "Show file", "Open folder", "Try again").
- Do: show unfitting task tiles disabled with a plain reason instead of hiding them.
- Do not: add a sidebar, a second window, collapsed "Advanced" sections, floating toasts, gradients, or a "Best choice" badge.
