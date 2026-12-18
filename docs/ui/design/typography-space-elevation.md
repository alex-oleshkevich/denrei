# Typography, space, radius, elevation

Original design sections: §4, §5. Section numbers (§) keep the original numbering; see the map in `SKILL.md`.

## 4. Typography

[L] Inter Variable everywhere (`font-optical-sizing: auto` picks the display cut for titles); JetBrains Mono →
`ui-monospace` for code, SHAs, versions. Weights are Linear's measured ones; text never looks heavy.

| Weight | Value | Use |
|---|---|---|
| `font-normal` | 450 | body default (set on `body`), IDs |
| `font-medium` | 500 | row titles, active items, labels, buttons |
| `font-semibold` | 600 | headings, titles |
| `font-bold` | 680 | logo glyphs only |

**One semantic scale** (`packages/kit/src/index.css` `@theme`, Tailwind's `text-xs…9xl` removed with `--text-*: initial`).
The default sizes are 12 px for metadata, 13 px for controls, 14 px for issue rows and 15 px for reading.

| Token | Size / line height | Tracking | Default weight | Use |
|---|---|---|---|---|
| `text-meta` | 12 / 1.45 | 0 | — | IDs, timestamps, counts, column headers, pills, `Kbd`, helper text, terminal / log output |
| `text-ui` | 13 / 1.5 | −0.006em | — | **default** (on `body`): sidebar, buttons, menus, inputs, tabs, settings rows + descriptions, section labels ("Properties", "Todos": `font-medium text-fg-tertiary`) |
| `text-row` | 14 / inherited | −0.013em | — | issue, sub-issue and relation titles |
| `text-body` | 15 / 1.6 | −0.006em | — | long-form reading: issue / epic / triage descriptions, **page documents**, comments, agent threads, release notes, rendered markdown, the ⌘K input |
| `text-heading` | 16 / 1.4 | −0.011em | 600 | section headings inside a view ("Activity", settings groups), dialog / sheet / alert titles, empty-state titles |
| `text-subtitle` | 18 / 1.4 | −0.012em | 600 | title inputs of create dialogs, peek titles, big stat values |
| `text-title` | 24 / 1.25 | −0.016em | 600 | entity and page titles: issue, epic, page, release, agent, settings page (Linear: 24/600) |
| `text-doc-h1` / `-h2` / `-h3` | 28 / 22 / 18 | −0.016 / −0.014 / −0.012em | 600 | headings inside a document (pages, markdown, descriptions, comments) |
| `text-doc-title` | 23–28 / 1.23 | −0.035em | 625 | the title of an issue, epic or page in its main view (the peek and settings keep `text-title`) |
| `text-code` | 0.875em | — | — | inline code and code blocks inside any text |
| `text-glyph-xs` | 9 / 1 | 0 | — | initials in avatars / badges up to 20 px, chart axes |
| `text-glyph-sm` | 14 / 1 | 0 | — | emoji page icons in rows, crumbs, menus, mentions |
| `text-glyph-md` | 18 / 1 | 0 | — | emoji picker cells, 56 px avatar initials |
| `text-glyph-lg` | 32 / 1 | 0 | — | the page header emoji |

Rules:
- **Reading text** (everything the editor renders) lives in one rule set, `packages/denrei-editor/src/editor.css`. Body text and quotes use `fg-secondary`. Headings, bold text and code blocks use `fg-primary`. A link has the body color and a 1 px underline in `brand-text` at 70%, full on hover. `--doc-size` (`text-body`, or `text-ui` in the compact variant) drives the spacing: 0.875 between blocks, 0.25 between list items, 2.25 / 2 / 1.5 above h1 / h2 / h3, 0.5 below a heading, 1.5 around a divider.
- The text column of a document is `max-w-doc` (`--container-doc`, 45 rem, Notion's default width), with the padding outside it (`box-content`).
- Pick by **role**, never by pixel size. A page document and an issue description are both `text-body`. A page title and an issue title are both `text-doc-title`.
- No arbitrary sizes (`text-[13px]`, `text-[0.8rem]`), no Tailwind defaults (`text-sm`), no inline `fontSize`. The guard test `ui/src/theme/typography.test.ts` fails on them, and checks that `cn()` (`packages/kit/src/lib/utils.ts`, `FONT_SIZE_TOKENS`) knows every token; a new token goes into both.
- shadcn parts added later arrive with `text-sm` / `text-xs` / `text-base`: rename them to `text-ui` / `text-meta`, and `text-base` to `text-heading` (titles) or `text-ui` (inputs).
- Tokens carry line height and tracking; don't add `leading-*` / `tracking-*` next to them except for a real exception (IDs: `tracking-[-0.02em]`; OTP digits).
- Avatar initials: `text-glyph-xs` up to 20 px, `text-meta` at 28 px, `text-body` at 40 px, `text-glyph-md` at 56 px.
- Issue keys (`MOB-123`) in lists: `text-meta`, `text-fg-tertiary`, tabular numbers, `tracking-[-0.02em]`.
- Numbers in counts and tables: `tabular` (tabular-nums).

---

## 5. Space, radius, elevation

- **Grid** [ours]: 4 px base. Common steps: 2, 4, 6, 8, 12, 16, 24, 32.
- **Heights** [ours]: list row 40 px, sidebar item 32 px, button/input 28 px (sm 24, lg 32), header 44 px.
- **Radius** [site] scale: 4 · 6 · 8 · 12 · 16 · 24 · 32 · 9999. App use [ours]: 4 for chips/checkboxes, 6 for buttons/inputs/menu items, 8 for cards/menus/popovers, 12 for dialogs. The 2026 refresh rounded tabs and border edges more [L].
- **Elevation** [site]: tonal levels first. Shadows only for floating layers:
  - `shadow-low` `0 1px 4px -1px #00000017` (light) / `0 2px 4px #0000001a` (dark-ish)
  - `shadow-medium` `0 3px 12px #00000017` / `0 4px 24px #0003`
  - `shadow-high` `0 7px 24px #0000000f` / `0 7px 32px #00000059`
  - Menus and popovers: `bg-level-3` + `border-primary` + `shadow-medium`. Dialogs: `shadow-high` + backdrop `rgb(0 0 0 / 0.4)`.
- **Borders**: 1 px hairline, `border-primary`. Before adding a separator, ask whether spacing or a tonal step already does the job [L].

### Cards

Every card uses `<Card>` (or `cardClass()` when the element is not a div) from `@/components/app`. Never hand-roll `rounded-[10px]`, `p-3`, `px-4 py-2.5` or `rounded-xl` on a card.

| Token | Utility | Value @14px | Use |
|---|---|---|---|
| `--spacing-card` | `p-card` | 16 | inner padding, all four sides |
| `--spacing-card-gap` | `gap-card-gap` | 12 | between cards in grids and stacks |
| `--spacing-card-inner` | `gap-card-inner` | 8 | between elements inside a card (header-to-body may use `gap-2`) |
| `--radius-card` | `rounded-card` | 10 | every card |

Settings cards use `surface="settings"`; rows inside a settings card keep `settingsRowClass` (already `p-4`), so don't double-pad. Compact cards (chips, tiles) keep `p-card` too. `interactive` adds hover `bg-band` and a focus ring.
