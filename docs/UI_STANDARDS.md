# activeLABEL Studio — UI Standards

All existing and future pages, modals, and components in `web/` **must** follow these standards so the entire application looks and behaves consistently.

## 1. Brand & Theme Palette (Active 5)
- **Brand Name**: `activeLABEL Studio` (via `web/src/editor/BrandLogo.tsx`). Never display `active5`, `activeLABLE`, `Rust`, or `offline` in user-facing UI.
- **Primary Brand Blue**: `#008CD2` (`--emerald`, hover `#0072AC`, soft tint `#E8F5FC`, border `#9CD4F0`).
- **Secondary Leaf Green**: `#6EB43F` / `#4D8E2B` (soft tint `#EEF7E8`, border `#B8DE9B`) for healthy/default status badges and dots.
- **Neutral Borders & Surfaces**: `#FFFFFF` elevated surfaces, `#F8FAFC` / `#F1F5F9` secondary tracks, `#CBD5E1` / `#E2E8F0` unfocused borders, `#0F172A` primary ink, `#64748B` muted ink.

## 2. Buttons (Global Standard in `web/src/styles.css`)
- **All buttons** inherit the global `button` system (`height: 36px`, `border-radius: 9px`, subtle surface gradient `#ffffff -> #f8fafc`, `1px solid #d5dce6`, subtle elevation, `:focus-visible` Active Blue ring).
- **Primary CTA** (`.primary` / `.btn-primary`): Active Blue gradient (`#0099e6 -> #0082c4`), `#0074b0` border, top inner highlight, soft blue shadow.
- **Size Modifiers**:
  - `.btn-sm`: `30px` height, `border-radius: 7.5px`, `12px` font.
  - `.btn-lg`: `42px` height, `border-radius: 10px`, `14px` font.
  - `.chip-btn`: `30px` height, `999px` pill radius; `.chip-btn.active` uses `#E8F5FC` fill and `#0072AC` text.
- **Flat Specialized Controls**: Sidebar nav (`.start-nav-btn`), tab buttons, and dropdown option rows explicitly keep `box-shadow: none`.

## 3. Tabs (Unified Segmented & Pill Standards)
- **Panel / Modal Tabs** (`.ps-tabs`, `.property-tabs`):
  - Segmented pill track (`background: #f1f5f9`, `1px solid #e2e8f0`, `border-radius: 10px`, `padding: 3px–4px`, `gap: 3px–4px`).
  - Active tab renders as an elevated white rounded pill (`#ffffff`, `1px solid #d5e6f2`, subtle shadow) with Active Blue `#008CD2` label/icon.
  - Tab labels stay on a single line (`white-space: nowrap`); counts use `.ps-tab-count` inline pill badges rather than wrapping text.
- **Category / Filter Tabs** (`.filter-strip`, `.symbol-tabs`):
  - Pill buttons (`border-radius: 9999px`, `height: 28px–30px`) with soft-blue gradient active state (`#e8f5fc -> #ddf0fa`, `#8ccae8` border, `#0072ac` text).

## 4. Lists & Dropdowns (Zero Native `<select>`)
- **Never use raw browser `<select>` elements.**
- Use `SelectField` (`web/src/components/SelectField.tsx`) for all standard dropdowns, or the matching custom listbox pattern (`.ps-select-trigger` / `.ps-select-menu` / `.ps-select-option`) when grouped icons/status badges are needed (e.g., OS Printer Target).
- Supports `compact`, `disabled`, `placement="top" | "bottom"`, `align="left" | "right"`, `role="listbox"`, `Escape` and outside-click dismissal, and Active Blue checkmark on the active item.

## 5. Textboxes & Numeric Inputs (Global Standard in `web/src/styles.css`)
- **All standalone `<input>` (text/number/url/search) and `<textarea>`** inherit the global textbox system: `height: 34px` (`32px` inside dense `label` forms), `border-radius: 8px`, `1px solid #cbd5e1`, subtle recessed inner shadow (`inset 0 1px 2px rgba(15, 23, 42, 0.04)`), hover `#94a3b8`, and Active Blue focus ring (`#008CD2` + `0 0 0 3px rgba(0, 140, 210, 0.15)`).
- **Numeric Stepper (`NumberField`)**: Use `NumberField` (`web/src/components/NumberField.tsx`) with left `−` and right `+` buttons plus direct keyboard typing (no native up/down spinner arrows; native spinners are hidden globally).
- Search/composer inputs nested inside styled wrapper containers (`.start-search`, `.symbol-search`, `.composer`) remain borderless internally and apply the focus ring to the wrapper via `:focus-within`.

## 6. Modals & Shared Label Rendering
- **Overlay Modals**: Render via `createPortal(..., document.body)` when triggered from inside transformed/backdrop-filtered panels (e.g., `DataSourceDialog.tsx`) so they always center in the full viewport.
- **Label Previews & Output**: All label previews (Overview thumbnails, Print Preview, and 1-bit rasterization) must use the shared millimeter SVG renderer (`web/src/editor/LabelSvgRenderer.tsx`) matching `LabelCanvas.tsx` 1:1.
