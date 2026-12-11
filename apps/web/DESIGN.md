---
name: Ravee
description: Industrial matte-black pocket field instrument for 24/7 Solana real-world asset markets.
colors:
  signal-orange: "#ff7a00"
  signal-orange-hover: "#ff8f24"
  signal-orange-soft: "rgba(255, 122, 0, 0.12)"
  phosphor-green: "#00dc82"
  phosphor-green-soft: "rgba(0, 220, 130, 0.11)"
  signal-crimson: "#ff3b5c"
  signal-crimson-soft: "rgba(255, 59, 92, 0.11)"
  telemetry-amber: "#f5b800"
  voltage-lime: "#c8ff2e"
  anodized-obsidian: "#060607"
  chassis-base: "#0b0c0e"
  panel-raised: "#111317"
  recessed-well: "#08090b"
  warm-bone: "#f5f2eb"
  chalk-primary: "#f5f5f7"
  steel-secondary: "#a1a7b3"
  slate-muted: "#7c8391"
  hairline-grid: "rgba(255, 255, 255, 0.11)"
  hairline-subtle: "rgba(255, 255, 255, 0.06)"
  hairline-strong: "rgba(255, 255, 255, 0.22)"
  hairline-dashed: "rgba(255, 255, 255, 0.24)"
typography:
  display:
    fontFamily: "Doto, Geist, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: "clamp(2.65rem, 6.6vw, 5.6rem)"
    fontWeight: 700
    lineHeight: 0.95
    letterSpacing: "-0.03em"
    fontFeature: "'tnum' 1"
  headline:
    fontFamily: "Doto, Geist, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.02em"
    fontFeature: "'tnum' 1"
  section-heading:
    fontFamily: "Doto, Geist, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-0.02em"
    fontFeature: "'tnum' 1"
  card-metric:
    fontFamily: "Geist, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.01em"
    fontFeature: "'tnum' 1"
  title:
    fontFamily: "Geist, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Geist, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  label:
    fontFamily: "Geist, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "0em"
    fontFeature: "'tnum' 1"
  micro:
    fontFamily: "Geist, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "0.02em"
    fontFeature: "'tnum' 1"
rounded:
  none: "0px"
  hairline: "1px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  rail: "76px"
components:
  button-primary:
    backgroundColor: "{colors.signal-orange}"
    textColor: "{colors.anodized-obsidian}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "8px 16px"
  button-primary-hover:
    backgroundColor: "{colors.signal-orange-hover}"
    textColor: "{colors.anodized-obsidian}"
  button-warm:
    backgroundColor: "{colors.warm-bone}"
    textColor: "{colors.anodized-obsidian}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "8px 16px"
  button-warm-hover:
    backgroundColor: "#ffffff"
    textColor: "{colors.anodized-obsidian}"
  button-outline:
    backgroundColor: "{colors.chassis-base}"
    textColor: "{colors.chalk-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "6px 14px"
  button-outline-hover:
    backgroundColor: "{colors.panel-raised}"
    textColor: "{colors.chalk-primary}"
  dashed-slot:
    backgroundColor: "{colors.recessed-well}"
    textColor: "{colors.steel-secondary}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "6px 14px"
  keycap:
    backgroundColor: "{colors.panel-raised}"
    textColor: "{colors.steel-secondary}"
    typography: "{typography.micro}"
    rounded: "{rounded.none}"
    padding: "2px 6px"
  change-pill-up:
    backgroundColor: "{colors.phosphor-green-soft}"
    textColor: "{colors.phosphor-green}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "4px 10px"
  change-pill-down:
    backgroundColor: "{colors.signal-crimson-soft}"
    textColor: "{colors.signal-crimson}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "4px 10px"
  select-trigger:
    backgroundColor: "{colors.chassis-base}"
    textColor: "{colors.chalk-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "8px 14px"
    height: "38px"
  rail-item:
    backgroundColor: "{colors.anodized-obsidian}"
    textColor: "{colors.steel-secondary}"
    typography: "{typography.micro}"
    rounded: "{rounded.none}"
    height: "68px"
    width: "76px"
  rail-item-active:
    backgroundColor: "{colors.panel-raised}"
    textColor: "{colors.chalk-primary}"
    height: "68px"
    width: "76px"
---

# Design System: Ravee

## Overview

**Creative North Star: "The Pocket Field Instrument"**

Ravee treats 24/7 Solana real-world asset trading like operating a precision matte-black synthesizer or handheld measurement instrument. Every screen is laid out on a crisp architectural grid of one-pixel hairline dividers, anodized dark surfaces, and high-contrast numeric readouts so live prices, multi-issuer spreads, and DEX liquidity depth read instantaneously without visual clutter.

Controls behave like physical hardware rather than generic web widgets: buttons carry razor-sharp corners, a subtle top-edge highlight, and a one-pixel downward press detent; search and utility fields sit inside recessed dashed slots; liquidity reads out on an eight-segment VU meter; and live feeds pulse through restrained phosphor-green LEDs.

We explicitly reject purple or neon AI gradients, soft rounded SaaS cards, heavy drop-shadow soup, and decorative sparkle chrome. Visual drama comes from disciplined contrast—anodized obsidian paired with a single calibrated electric-orange signal—and live market telemetry.

**Key Characteristics:**
- **Zero-radius precision:** Sharp 0px corners across panels, buttons, inputs, and chips; circular geometry is reserved strictly for status LEDs and unread count badges.
- **Hairline grid architecture:** Flat tonal stepping (`#060607` → `#0b0c0e` → `#111317`) separated by 1px translucent white dividers instead of floating shadowed cards.
- **Dot-matrix display + clean sans:** `Doto` pixel typography anchors brand wordmarks, monumental headlines, and strip badges, while `Geist` with tabular numerals drives dense financial tables and copy.
- **Tactile hardware micro-feedback:** Crisp 100–160ms easing (`cubic-bezier(0.22, 1, 0.36, 1)`), 1px mechanical press detents, and brief green/crimson tick flashes on live price updates.

## Colors

A dark-first anodized obsidian chassis punctuated by a single high-visibility electric orange accent, warm bone tactile highlights, and strictly semantic market-direction signals.

### Primary
- **Signal Orange** (`#ff7a00`): Primary action fills, active navigation detents, focus-visible rings (2px solid), range-slider thumbs, brand cap on the desktop rail, and peak liquidity meter bars.
- **Signal Orange Hover** (`#ff8f24`): Hover state for primary hardware buttons and range-slider thumbs.
- **Signal Orange Soft** (`rgba(255, 122, 0, 0.12)`): Subtle active tinting and dashed-slot focus wash (`rgba(255, 122, 0, 0.03)`).

### Secondary
- **Phosphor Green** (`#00dc82`): Positive market moves, live 24/7 market LEDs, connected wallet indicators, high-liquidity tier labels, and uptick price flashes.
- **Phosphor Green Soft** (`rgba(0, 220, 130, 0.11)`): Fill behind positive change pills and uptick tick-flash washes.
- **Signal Crimson** (`#ff3b5c`): Negative market moves, downtick price flashes, and destructive/warning market states.
- **Signal Crimson Soft** (`rgba(255, 59, 92, 0.11)`): Fill behind negative change pills and downtick tick-flash washes.
- **Telemetry Amber** (`#f5b800`): Low-liquidity warnings (`< $15k`) and caution callouts.
- **Voltage Lime** (`#c8ff2e`): High-contrast secondary data highlight reserved for specialized chart or telemetry accents.

### Neutral
- **Anodized Obsidian** (`#060607`): Root page canvas, desktop SideRail background, ticker strip, and dark text ink on orange or warm-bone buttons.
- **Recessed Well** (`#08090b`): Inset utility slots (`.te-dashed-slot`), telemetry strips, empty-state frames, and sub-bars recessed below the base plane.
- **Chassis Base** (`#0b0c0e`): Primary surface plane for panels, headers, outline buttons, selects, and mobile bottom navigation.
- **Panel Raised** (`#111317`): Hover surfaces, active SideRail items, keycaps, and elevated interactive cells.
- **Warm Bone** (`#f5f2eb`): High-contrast inverted hardware button fill (`.te-btn-white`) and secondary allocation bar tone; shifts to pure `#ffffff` on hover.
- **Chalk Primary** (`#f5f5f7`): Primary text, asset tickers, prices, and active nav labels.
- **Steel Secondary** (`#a1a7b3`): Supporting copy, inactive nav labels, table metadata, and liquidity figures.
- **Slate Muted** (`#7c8391`): Captions, timestamps, footer attribution, and empty/null numeric dashes.
- **Hairline Grid** (`rgba(255, 255, 255, 0.11)`): Structural 1px borders dividing sections, rail cells, and grid columns.
- **Hairline Subtle** (`rgba(255, 255, 255, 0.06)`): Soft internal row dividers inside dropdowns and dense tables.
- **Hairline Strong** (`rgba(255, 255, 255, 0.22)`): Floating popover borders, high-emphasis frames, and hover-strengthened outline buttons.
- **Hairline Dashed** (`rgba(255, 255, 255, 0.24)`): 1px dashed perimeter on recessed utility slots and empty-state icon wells.

### Named Rules
**The One Signal Rule.** Signal Orange (`#ff7a00`) is reserved for interactive intent, active selection, and peak indicators—never for market direction. Market gain and loss belong exclusively to Phosphor Green (`#00dc82`) and Signal Crimson (`#ff3b5c`). Audit test: if an orange element represents a price gain or loss, recolor it immediately.

## Typography

**Display Font:** `Doto` (weights 500–800, fallback `Geist, -apple-system, BlinkMacSystemFont, sans-serif`) delivers a dot-matrix hardware readout voice for the lowercase `ravee` wordmark, monumental landing headlines, and ticker-strip mode labels. **Body & UI Font:** `Geist` (fallback `-apple-system, BlinkMacSystemFont, sans-serif`) provides crisp neo-grotesque legibility across dense tables, controls, and narrative copy.

### Hierarchy
- **Display** (`Doto` Bold 700, `clamp(2.65rem, 6.6vw, 5.6rem)`, line-height `0.95`, tracking `-0.03em`, `text-wrap: balance`): Full-bleed landing hero headline only, constrained to `16ch`.
- **Section Heading** (`Doto` Bold 700, `1.75rem–2rem` / 28px–32px, line-height `1.08`, tracking `-0.02em`): Primary section headings and clock readouts.
- **Headline** (`Doto` Bold 700, `1.25rem–1.375rem` / 20px–22px, line-height `1.1`, tracking `-0.02em`): Brand wordmarks (`ravee`) and workbench module titles.
- **Card Metric** (`Geist` Semibold/Bold 600–700, `1.125rem` / 18px, line-height `1.25`, tabular numerals): Market card ticker symbols, prices, and mobile wordmarks.
- **Title** (`Geist` Semibold 600, `1rem` / 16px, line-height `1.35`, tracking `-0.01em`): Card titles, empty-state headings, and panel section headers.
- **Body** (`Geist` Regular 400, `0.875rem` / 14px, line-height `1.5`, `text-wrap: pretty`): Navigation links, descriptions, and readable prose (typically capped around `38ch–40ch` in centered states).
- **Label** (`Geist` Semibold 600, `0.8125rem` / 13px, line-height `1.25`, tabular numerals): Table cells, buttons, dropdown triggers, telemetry metrics, and change pills.
- **Micro** (`Geist` Semibold 600, `0.6875rem` / 11px, line-height `1.2`, tracking `0.02em`, tabular numerals): SideRail labels, keycap shortcuts (`⌘K`, `⌘J`), liquidity tier tags, and `Doto` ticker-strip badges.

### Named Rules
**The Tabular Lock Rule.** Every price, percentage change, volume, liquidity figure, wallet address snippet, and clock readout must apply `tabular-nums` (`font-variant-numeric: tabular-nums`) so live updates never cause horizontal layout jitter.

## Layout

App routes run full-bleed inside a locked hardware chrome shell: a fixed `76px` left `SideRail` on desktop (`md` ≥ 768px) with main content offset via `76px` left padding, switching on mobile (`< 768px`) to a `56px` sticky top bar and a fixed bottom navigation bar with `env(safe-area-inset-bottom)` clearance. The standalone landing page (`/`) omits the rail and centers content within a `1200px` max-width container (`1040px` for the centered hero lockup) with `20px` mobile / `32px` desktop horizontal gutters.

Within app views, sections stack edge-to-edge along continuous 1px horizontal and vertical hairline borders (`rgba(255, 255, 255, 0.11)`): a `40px` live ticker strip, a `60px` desktop telemetry bar, and a 12-column market stage (`xl:grid-cols-12`, 8-column primary instrument + 4-column companion feed). Base spacing follows a 4px/8px rhythm (`4px`, `8px`, `16px`, `24px`, `32px`), and interactive touch targets automatically expand from `24px` (`--target-size`) to `44px` under `@media (pointer: coarse)`.

## Elevation & Depth

Ravee is fundamentally flat and architectural. Hierarchy is established through four matte tonal steps (`#060607` → `#08090b` → `#0b0c0e` → `#111317`) and 1px hairline borders rather than ambient drop shadows. Drop shadows appear strictly on transient top-layer popovers (such as `CustomSelect` listboxes), while hardware buttons and keycaps use 1px inset bevels to convey physical tactility. Modals use the native `<dialog>` top layer over a darkened, lightly blurred backdrop (`rgba(4, 4, 6, 0.82)` with `backdrop-filter: blur(6px)`).

**Shadow Vocabulary:**
- **Button Bevel Orange:** `inset 0 1px 0 rgba(255, 255, 255, 0.24)` — subtle upper edge highlight on `.te-btn-orange`.
- **Button Bevel Warm:** `inset 0 1px 0 rgba(255, 255, 255, 0.6)` — crisp upper edge highlight on `.te-btn-white`.
- **Keycap Inset:** `inset 0 -1px 0 rgba(0, 0, 0, 0.5)` — recessed lower lip on `.te-keycap` shortcut badges.
- **Popover Float:** `0 16px 40px rgba(0, 0, 0, 0.8)` — deep grounding shadow reserved exclusively for floating dropdown menus (`CustomSelect`).
- **LED Pulse:** `0 0 0 0 rgba(0, 220, 130, 0.5)` expanding to `0 0 0 4px rgba(0, 220, 130, 0)` — 2.2s live status halo on `.te-led-pulse`.

### Named Rules
**The Flat Chassis Rule.** Panels, cards, and navigation chrome never cast drop shadows. Use tonal stepping and 1px hairline dividers for structure, reserving shadows solely for floating dropdown overlays and 1px inset hardware bevels.

## Shapes

Ravee commits to razor-sharp `0px` corners across all structural containers, buttons, inputs, chips, tables, modals, and range-slider thumbs. A `1px` micro-radius appears only on transient `PriceFlash` highlight wrappers. Full circular geometry (`9999px`) is strictly limited to live status LED dots (`6px–8px`) and numeric unread alert counters (`16px`).

Borders carry functional meaning: solid 1px hairlines (`rgba(255, 255, 255, 0.11)` / `0.18` / `0.22`) frame permanent structure and controls, while 1px dashed borders (`rgba(255, 255, 255, 0.24)`) identify recessed interactive utility slots (`.te-dashed-slot`) and empty-state instrument wells. Hero emblem frames add `8px` Signal Orange corner L-brackets as an optical registration motif.

## Components

### Buttons (`.te-btn-orange`, `.te-btn-white`, `.te-btn-outline`)
Tactile hardware keys with `0px` corners, crisp inner edge highlights, and a `1px` downward press detent (`transform: translateY(1px)` over `100ms`).
- **Primary Orange (`.te-btn-orange`):** `#ff7a00` fill, `#060607` bold text, `inset 0 1px 0 rgba(255,255,255,0.24)`, padding `8px 16px` (or `14px 28px` on hero CTA). Hover shifts to `#ff8f24`; active presses down `1px`; disabled suppresses hover/press; `:focus-visible` shows a `2px solid #ff7a00` ring with `2px` offset.
- **Warm Bone (`.te-btn-white`):** `#f5f2eb` fill, `#060607` bold text, `inset 0 1px 0 rgba(255,255,255,0.6)`, hover `#ffffff`, active presses down `1px`.
- **Outline (`.te-btn-outline`):** `#0b0c0e` fill, `#f5f5f7` text, `1px solid rgba(255,255,255,0.18)`, padding `6px 14px`. Hover lifts to `#111317` with `rgba(255,255,255,0.42)` border; active presses down `1px`.

### Recessed Dashed Slots & Keycaps (`.te-dashed-slot`, `.te-keycap`)
Recessed input wells and physical keyboard-cap badges inspired by studio hardware.
- **Dashed Slot:** `#08090b` recessed fill, `1px dashed rgba(255,255,255,0.24)`, padding `6px 14px`, `#a1a7b3` label text. On hover or `:focus-within`, the dashed border snaps to `#ff7a00` with a `rgba(255,122,0,0.03)` wash (suppressing redundant inner input outlines).
- **Keycap:** `#111317` fill, `1px solid rgba(255,255,255,0.16)`, `inset 0 -1px 0 rgba(0,0,0,0.5)`, `2px 6px` padding, `11px` semibold `#a1a7b3` text.

### Chips & Market Pills (`ChangePill`)
Compact, sharp-edged directional readouts that pair a triangular glyph (`▲` / `▼`) with tabular percentages.
- **Sizes:** `sm` (`2px 6px` padding, `12px` text) and `md` (`4px 10px` padding, `13px` text, `78px` min-width).
- **States:** Positive uses `rgba(0,220,130,0.10)` fill, `rgba(0,220,130,0.30)` border, `#00dc82` text; negative uses `rgba(255,59,92,0.10)` fill, `rgba(255,59,92,0.30)` border, `#ff3b5c` text; null renders a muted `#7c8391` em-dash.

### Inputs & Custom Selects (`CustomSelect`, `.te-slider`)
Sharp-edged form controls with keyboard navigation and mechanical feedback.
- **Custom Select:** `38px` min-height, `164px` min-width, `#0b0c0e` fill, `1px solid rgba(255,255,255,0.18)` border, `8px 14px` padding, `13px` `#f5f5f7` text, and a rotating chevron. Open state locks border to `#ff7a00` and fill to `#111317`; the floating listbox uses `#0b0c0e`, `1px solid rgba(255,255,255,0.22)`, `0 16px 40px rgba(0,0,0,0.8)`, and `rgba(255,255,255,0.06)` row dividers.
- **Hardware Slider (`.te-slider`):** `3px` track (`rgba(255,255,255,0.14)`) with a rectangular `12px × 16px` Signal Orange thumb (`1px solid #060607`, `0px` radius) that scales to `1.08` and brightens to `#ff8f24` on hover.

### Navigation (`SideRail`)
A fixed `76px` desktop hardware rail capped by a `72px` full-orange `ravee` brand block, followed by `68px` stacked section cells separated by `1px` hairlines (`rgba(255,255,255,0.11)`).
- **States:** Inactive cells sit on `#060607` with `#a1a7b3` icons/labels and hover to `#0b0c0e`/`#f5f5f7`. Active cells step to `#111317` with `#f5f5f7` text, a `#ff7a00` icon, and an animated `3px` left Signal Orange detent bar (`.te-rail-indicator`). The bottom stacks a 24/7 NYSE clock cell (`#08090b`) and a `68px` primary orange Wallet button (or connected wallet address + disconnect trigger). Mobile converts to a `56px` translucent sticky header and a `54px` bottom tab bar with a `2.5px` top orange active bar.

### Modals & Sheets (`ModalDialog`)
Native `<dialog>` top-layer containers with `160ms` `var(--ease-sharp)` entry/exit transitions (`translateY(6px) scale(0.98)` for modals; `translateY(18px)` bottom-anchored on `max-sm` for sheets), reduced to `80ms` fade under `prefers-reduced-motion: reduce`.

### Signature Components
- **Liquidity VU Meter (`LiquidityMeter`):** An 8-bar logarithmic ascending equalizer (`3px` wide bars, `2px` gaps, heights ramping `5px` to `12px`) where unlit bars are `rgba(255,255,255,0.14)`, lit bars are `#f5f5f7`, and the top two peak bars ignite in `#ff7a00`, paired with tabular USD liquidity and optional `Low` (`#f5b800`) / `Good` (`#a1a7b3`) / `High` (`#00dc82`) tier text.
- **Live Price Flash (`PriceFlash`):** Wraps formatted tabular prices and fires a `520ms` `.te-tick-up` (`#00dc82` / `rgba(0,220,130,0.16)`) or `.te-tick-down` (`#ff3b5c` / `rgba(255,59,92,0.16)`) pulse on live value changes without flashing on initial mount.
- **Hardware Empty State (`HardwareEmptyState`):** Centered empty-state panel pairing a custom 44px geometric schematic SVG inside a `1px dashed rgba(255,255,255,0.18)` `#08090b` well with a `16px` semibold title, `13.5px` `40ch` description, and optional action slot.

## Do's and Don'ts

### Do:
- **Do** keep corners sharp (`0px` radius) across all panels, buttons, inputs, tables, and chips; reserve `9999px` circular geometry strictly for `6px–8px` LED status dots and `16px` alert count badges.
- **Do** separate adjacent modules with `1px` hairline borders (`rgba(255, 255, 255, 0.11)`) and matte tonal stepping (`#060607`, `#08090b`, `#0b0c0e`, `#111317`) instead of drop shadows.
- **Do** apply `tabular-nums` to every price, percentage, volume, liquidity figure, address snippet, and clock readout.
- **Do** use `Doto` (`.font-pixel`) deliberately for brand wordmarks, monumental hero headlines, and compact ticker-strip badges while keeping tables, forms, and body copy in `Geist`.
- **Do** honor `prefers-reduced-motion` on all continuous and entrance animations (`.te-led-pulse`, `.te-page-enter`, `.te-rail-indicator`, `.ravee-ticker-track`, and `dialog:modal`).
- **Do** enforce `44px` minimum touch targets on coarse pointers (`@media (pointer: coarse)`) for toolbar and navigation controls.

### Don't:
- **Don't** introduce purple/neon AI gradients, glassmorphism card soup, rounded pill buttons, or decorative sparkle badges anywhere in the interface.
- **Don't** use Signal Orange (`#ff7a00`) to indicate positive or negative price movement; keep market direction strictly Phosphor Green (`#00dc82`) and Signal Crimson (`#ff3b5c`).
- **Don't** apply drop shadows to cards, panels, or navigation chrome; reserve `0 16px 40px rgba(0, 0, 0, 0.8)` exclusively for floating dropdown overlays.
- **Don't** add a light-mode toggle or bright white page surfaces; keep Warm Bone (`#f5f2eb`) confined to `.te-btn-white` accents and data series highlights.
- **Don't** strip `:focus-visible` outlines (`2px solid #ff7a00`, `2px` offset) except on inputs nested inside `.te-dashed-slot` where the outer slot border transitions to `#ff7a00`.
