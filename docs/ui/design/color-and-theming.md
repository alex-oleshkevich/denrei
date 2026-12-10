# Color and theming

Original design sections: §3. Section numbers (§) keep the original numbering; see the map in `SKILL.md`.

## 3. Color

### 3.1 Generated themes [L]
Linear doesn't hand-author themes. A theme is **generated from three inputs**: **base color**, **accent color**, **contrast**. From these it derives 100+ variables in a **perceptually uniform space** (LCH). Before that system, each theme needed 98 hand-set variables.
- **Perceptual uniformity**: equal lightness reads as equally light across hues, so any base/accent pair produces a balanced theme.
- **Contrast is a user control**: raising it produces high-contrast themes for accessibility at no extra cost.
- **Low chrome**: limit how much accent goes into neutrals (2024). Neutrals moved from cool blue-gray to **warmer, less saturated gray** (2026), but not so warm they look muddy.
- **Nested themes**: a selected row, a focused element, a menu, or an elevated surface regenerates the theme with that surface as the new base, so text, borders, and controls on top re-derive their contrast. Each is scoped to its subtree by a nested `ThemeProvider`.

**[ours]** We do the same in **OKLCH**, which Tailwind v4 and shadcn already use:
- `theme(base, accent, contrast) → tokens` is a pure TS function (using `culori`). It runs at boot and when settings change, and writes CSS variables onto a scope element.
- Built-in Light and Dark are just presets of the generator, not separate hand-tuned palettes.
- `<ThemeScope base=…>` re-derives tokens for a subtree (selection, menus, popovers, toasts). Portals use a themed portal so they inherit the right scope.
- Users can create custom themes (base, accent, contrast) in Preferences; high-contrast is contrast ≥ 80.

### 3.2 Token tiers
```
inputs  (base, accent, contrast)
  ↓ generator
scale   (neutral-0…neutral-12, accent-1…accent-12)       ← never used in components
  ↓ aliases
semantic tokens                                         ← the only thing components use
  ↓ mapping
shadcn variables (--background, --foreground, --muted, --border, --ring, --primary …)
```

Semantic aliases follow Linear's naming [site]:

| Token | Role |
|---|---|
| `bg-level-0` | app background (deepest) |
| `bg-level-1` | sidebar, panels |
| `bg-level-2` | cards, inputs, hovered rows |
| `bg-level-3` | menus, popovers, selected rows |
| `text-primary` | titles, body; dark is #eeeeee, never pure white (APCA Lc −96) |
| `text-secondary` | secondary labels; dark is #d0d5d9 |
| `text-tertiary` | metadata, placeholders |
| `text-quaternary` | disabled, faint hints |
| `border-primary` | default hairline |
| `border-secondary` | emphasized hairline (inputs, focus-adjacent) |
| `accent` / `accent-hover` | primary actions, focus ring, links, selection |

Reference values (Linear marketing site, dark / light) [site]. Use them to calibrate the generator, not as hardcoded constants:

| Token | Dark | Light |
|---|---|---|
| bg-level-0 | `#08090a` | `#ffffff` |
| bg-level-1 | `#0f1011` | `#f8f8f8` |
| bg-level-2 | `#141516` | `#f4f4f4` |
| bg-level-3 | `#191a1b` | `#f0f0f0` |
| text-primary | `#f7f8f8` | `#282a30` |
| text-secondary | `#d0d6e0` | `#3c4149` |
| text-tertiary | `#8a8f98` | `#6f6e77` |
| text-quaternary | `#62666d` | `#86848d` |
| border-primary | `#23252a` | `#e9e8ea` |
| border-secondary | `#34343a` | `#e4e2e4` |
| accent | `#7170ff` | `#7170ff` |
| accent-hover | `#828fff` | `#8989f0` |

Utility tokens (no raw colours in components; the guard `ui/src/theme/tokens.test.ts` fails on hex/rgb/oklch literals, Tailwind palette classes, `text-white`, `bg-black/10` and arbitrary colour classes, like `typography.test.ts` does for font sizes; theme-preset previews opt out with `// token-guard: theme-preset`):
- `text-on-solid`: text and icons on saturated solids (`bg-hue-*-solid`, `bg-brand`, `bg-error`); white in both modes.
- `bg-overlay`: modal backdrop scrim for dialog, alert dialog and sheet (alpha included, per mode).
- `bg-control-thumb`: slider thumb fill.

Note how close the dark levels are: elevation comes from tiny lightness steps (~2–3 L%), not from shadows.

### 3.3 Semantic product colors [ours]
Status colors depend only on the status **category**; projects can recolor individual statuses.

| Category | Icon | Default color |
|---|---|---|
| triage | dashed circle + arrow | orange |
| backlog | dashed circle | text-tertiary |
| unstarted | empty circle | text-secondary |
| started | partially filled circle (fill = position within started statuses) | yellow |
| completed | filled circle + check | accent (indigo) |
| canceled / duplicate | filled circle + × | text-quaternary |

- Priority uses bar icons (urgent = filled square with `!`, orange-red). Only *urgent* gets color.
- Session status: running = accent pulse, asking = yellow, error = red, idle = secondary, closed = quaternary; an offline runner = orange marker.
- Labels use the project/workspace color as a **6 px dot**, never a filled pill. That keeps lists calm.
- Red/green appear only for errors and success states, never as decoration.
