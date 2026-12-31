# Sinturon ni Hudas — Minimalistic UI Design Specification

**Direction:** **Atmospheric Nocturne** (Recommended) with a built-in **Ultra-Bare Cinema** fallback.  
**Core Goal:** Strip away heavy dark-navy web cards, overflowed text, and noisy keybind walls so the rain-dampened *barangay* street, *katol* ember, and pyrotechnics own the screen.

---

## 1. Design Principles

1. **No Boxes Over the Street:** Remove opaque cards, thick borders, and drop shadows from gameplay UI. Use crisp floating typography with soft dark text shadows (`text-shadow`) so the 3D scene breathes right to the edges.
2. **Cut the Copy by 70%+:** Every gameplay label is 1–3 words. No full sentences on the HUD, no multi-line descriptions inside the radial wheel, and no marketing paragraph on the pause overlay.
3. **Warm Night Palette:** Shift from cold slate-navy (`#090c14`) to warm smoked charcoal (`rgba(14, 12, 11, ...)`), warm *parol* ivory, and *katol* ember gold so UI elements feel lit by the same streetlamps and fuses as the world.
4. **Sharp World, Soft Scrims:** Never blur the entire viewport during gameplay (such as when opening the radial wheel). Use light radial vignettes so sparks and puddles stay sharp behind the UI.
5. **Fast Fallback to Ultra-Bare Cinema:** Structure styles and timers cleanly so if live screenshots still feel too busy, we can toggle to an icon-only wheel and auto-hiding HUD in minutes.

---

## 2. Color Tokens & Typography

### 2.1 Color Palette (`src/styles/main.css`)

| Token | Value | Purpose |
| :--- | :--- | :--- |
| `--ink-primary` | `#f6efe2` | Primary text and active icons (warm *parol* ivory) |
| `--ink-muted` | `rgba(246, 239, 226, 0.56)` | Secondary labels, clock, inactive icons |
| `--ink-faint` | `rgba(246, 239, 226, 0.30)` | Slot numbers, subtle dividers |
| `--accent-ember` | `#ff7a33` | *Paputok* accent, cooking ring, progress bar |
| `--accent-gold` | `#f4be66` | Active wheel rim, midnight clock glow, primary focus |
| `--accent-pailaw` | `#74e4b5` | Subtle dot/tag for *Pailaw* items (*Fountain*, *Luces*) |
| `--surface-warm` | `rgba(15, 13, 12, 0.54)` | Translucent radial slices and minimal control surfaces |
| `--surface-active` | `rgba(244, 190, 102, 0.16)` | Active radial wedge tint |
| `--hairline` | `rgba(246, 239, 226, 0.14)` | 1px dividers and thin borders |
| `--text-shadow-hud` | `0 1px 10px rgba(8, 6, 5, 0.85), 0 1px 2px rgba(0, 0, 0, 0.9)` | Readability over bright sparks without needing boxes |

### 2.2 Typography
- **Font Stack:** Zero-download native sans (`system-ui, -apple-system, 'Segoe UI', sans-serif`) for instant load.
- **Hierarchy:**
  - Title: `clamp(32px, 5vw, 48px)`, weight `300` for `Sinturon ni` and `700` for `Hudas`, tight tracking (`-0.02em`).
  - Active HUD Item: `15px`, weight `600`, clean letter-spacing (`0.01em`).
  - Clock & Micro-labels: `11px`, weight `500`, wide tracking (`0.12em`), uppercase where needed, `font-variant-numeric: tabular-nums`.

---

## 3. UI Surfaces

### 3.1 Gameplay HUD (Whisper-Quiet)

No corner card, no background fill, no permanent keybind wall.

- **Top-Right Clock (`#hud-clock`):**
  - Floating minimal time: `11:55 PM` (drop `DEC 31 ·`).
  - Warm ivory at `72%` opacity. At midnight, softly shifts to `--accent-gold` (`12:00 AM · 2027`, no emoji).
- **Bottom-Right Equipped Item (`#hud-corner`):**
  - Single borderless row, right-aligned:
    - **Icon:** `20px` minimalist SVG silhouette of the equipped firecracker.
    - **Name:** Short name only (`Kwitis`, `Baby Rocket`, `El Diablo`, `Bawang`, `Triangulo`, `Sinturon`, `Fountain`, `Luces`).
    - **Category & Variant Indicator:** One `5px` glowing dot (`--accent-ember` for *Paputok*, `--accent-pailaw` for *Pailaw*). For multi-variant slots, render tiny `4px` variant pips (`● ○` or `● ○ ○`) instead of `[R] 1/2`.
  - **Auto-Fading Control Whisper (`#hud-hints`):**
    - One compact hairline below the item name (e.g., `LMB Light · RMB Bote · R Flip`).
    - Appears at `80%` opacity for **3.5 seconds** when equipping a new item or flipping a variant, then smoothly fades to `0%` opacity (`transition: opacity 600ms ease`).
    - Also gently fades in while the radial wheel is closed right after a selection.
- **Crosshair (`#crosshair`) & Context Prompt (`#context-prompt`):**
  - **Default:** Minimal `3px` warm-ivory dot (`opacity: 0.72`) with soft shadow.
  - **Interactive / Cooking State:** Smoothly expands a `14px` hairline `--accent-ember` ring around the dot when hovering an interactive target (bottle / unlit fuse) or cooking a fuse.
  - **Context Prompt:** Borderless floating micro-text (`12px`, `--accent-gold`) centered just below the crosshair (e.g., `LMB Light Fuse`, `LMB Slot in Bote`) with zero pill background.
- **F3 Performance Monitor (`#perf-hud`):**
  - Hidden by default (`F3` toggles). Clean translucent warm-charcoal monospace block in top-left with `1px` `--hairline` border.

---

### 3.2 Radial Selector Wheel (`Hold Q` / `Tab`)

Fixes all current issues: zero text overflow, zero full-screen blur, zero description clutter, and no cursor dot covering text.

- **Backdrop:**
  - Remove `backdrop-filter: blur(4px)` from `#radial-wheel-overlay`.
  - Use a gentle centered radial vignette (`radial-gradient(circle at center, rgba(10, 8, 7, 0.44) 0%, rgba(10, 8, 7, 0.0) 58%)`) so sparks and street lights remain crisp.
- **Ring Geometry (`viewBox="-210 -210 420 420"`):**
  - `rInner = 84`, `rOuter = 176`, clean `3°` gap between slices.
  - Idle wedge: `--surface-warm` fill, `1px` `--hairline` stroke.
  - Active wedge: `--surface-active` fill, `1.5px` `--accent-gold` stroke, subtle `5px` outward radial nudge.
- **Icon-First Wedge Content (No Overflow):**
  - Each of the 6 wedges renders a custom **26×26 minimalist SVG line-art silhouette** (`src/ui/FirecrackerIcons.ts`) plus **one short label** (`1–2` words max, dynamically showing the active variant name so no double-names like `Baby Rocket · El Diablo` ever appear):

| Slot | Hotkey | Icon Silhouette | Wedge Label (Active Variant) |
| :---: | :---: | :--- | :--- |
| 0 | `1` | Angled rocket on stick | `Kwitis` |
| 1 | `2` | Small whistler / mini tube | `Baby Rocket` / `El Diablo` |
| 2 | `3` | Garlic bulb / folded triangle | `Bawang` / `Triangulo` |
| 3 | `4` | Herringbone braided belt | `Sinturon` |
| 4 | `5` | Conical fountain + spark rays | `Fountain` |
| 5 | `6` | Sparkler wire + starburst | `Luces` |

  - Slot number (`1`–`6`) sits quietly near the outer edge at `--ink-faint` (no square brackets).
- **Clean Center Hub:**
  - No opaque circle box; open translucent center (`rgba(12, 10, 9, 0.45)` soft disc with no thick gold border).
  - Shows only:
    1. **Active Item Name** (`14px`, bold ivory, e.g. `Bawang` or `Luces · Gold`)
    2. **Category Tag** (`9px`, tracked uppercase, `PAPUTOK` in ember or `PAILAW` in emerald)
    3. **Variant Cue** *(only for multi-variant slots)*: tiny `R · Switch` + variant dots (`● ○`).
  - **Removed:** Full-sentence descriptions and `"Move mouse to select · Release Q/Tab"`.
- **Directional Rim Indicator (Replaces Floating Dot):**
  - Remove `#wheel-cursor-dot` from floating over the center text.
  - Render a glowing **40° `--accent-gold` SVG arc** riding along `r = 79` (just inside the inner ring edge), rotated continuously to match the virtual pointer vector `(vx, vy)` once past the deadzone.

---

### 3.3 Start, Loading & Pause Overlay (`#modal-overlay`)

No centered rounded SaaS modal box. Let the live rain-dampened street show through.

- **Backdrop:**
  - Soft warm-dark atmospheric scrim (`linear-gradient(90deg, rgba(8, 7, 6, 0.78) 0%, rgba(8, 7, 6, 0.42) 55%, rgba(8, 7, 6, 0.22) 100%)`) with no heavy blur, letting the street, *parols*, and wet puddles act as the living menu background.
- **Layout (Left-Anchored Editorial Stack, `max-width: 340px`):**
  - **Eyebrow:** `11:55 PM · MEDIA NOCHE` (`10px`, uppercase, wide tracking, `--accent-gold`).
  - **Title:** `Sinturon ni` (light) `Hudas` (bold, warm gold-ember).
  - **No Subtitle Paragraph:** Keep the title clean; zero descriptive paragraph.
  - **Loading State (`#loading-section`):**
    - `2px` hairline progress bar (`#loading-bar`) with warm ember glow + single short status line (`#loading-status`).
  - **Ready / Pause State (`#enter-section`):**
    - **Primary Button (`#btn-enter`):** Sleek full-width button with `1px` `--accent-gold` hairline border, warm translucent fill, crisp ivory text (`Enter Street` on start, `Resume` on pause). Subtle warm gold wash on hover.
    - **Minimal Settings Rows:** Clean label + compact control (`Graphics`, `Volume`, `Sensitivity`) with thin hairline range sliders and borderless dark-warm `<select>`.
    - **Footer Controls Line:** One quiet, low-contrast single line at the bottom of the screen:
      `WASD Move · Q Wheel · 1–6 Equip · R Flip · LMB Light · RMB Place · F Katol`

---

## 4. Built-In Fallback: Ultra-Bare Cinema Mode

If live screenshots show that even Whisper-Quiet feels too present, we can switch to **Ultra-Bare Cinema** with two small changes (supported via a `data-ui-mode="cinema"` attribute on `<body>`):
1. **Auto-Hide Corner HUD & Clock:** Fade `#hud-corner` and `#hud-clock` to `0%` opacity after 4 seconds of idle walking; reveal them for 3.5 seconds only on item equip, variant flip, or minute change near midnight.
2. **Icon-Only Wheel Wedges:** Hide the text labels inside the 6 wheel wedges so only the SVG silhouettes appear on the ring, with the selected item's name shown in the center.

---

## 5. Implementation & Compatibility Checklist

Files to update when we build this spec:
- `index.html` — Slim down markup, separate top-right clock, remove modal subtitle paragraph and `<kbd>` walls.
- `src/styles/main.css` — Implement Atmospheric Nocturne tokens, borderless HUD, open ring wheel, editorial overlay, and `data-ui-mode="cinema"` hook.
- `src/ui/FirecrackerIcons.ts` *(new)* — 6 clean, crisp inline SVG path definitions for each firecracker slot (plus variant silhouettes for *El Diablo* and *Triangulo*).
- `src/ui/RadialWheelHud.ts` — Render SVG icons, short single-variant wedge labels, rotating inner-rim arc indicator, and trigger the 3.5s auto-fade hint timer on equip/variant change.
- `src/ui/LoadingAndSettingsHud.ts` — Update button copy (`Enter Street` / `Resume`), minimal clock formatting, and crosshair state hook.

**Smoke-Test Compatibility (`scripts/verify-smoke.mjs`):**
- Preserve exact DOM IDs `#enter-section`, `#loading-status`, `#btn-enter`, `#radial-wheel-overlay`, `#hud-corner`, `#perf-hud`, and `.hidden` class toggling so `npm run verify:smoke` and `npm test` continue to pass unchanged.
