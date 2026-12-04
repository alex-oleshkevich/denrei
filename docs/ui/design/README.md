# UI design

How the UI looks, behaves and gets built: Linear's approach adapted to React +
shadcn/ui + Tailwind v4. Evidence tags used everywhere in the references:
**[L]** stated by Linear, **[site]** measured from linear.app marketing-site CSS
(2026-11-12; proxy for the app), **[ours]** our decision.

## Direction

Linear for work views (lists, boards, issue and release pages, settings): dense, calm,
keyboard-first. T3 Code for agent surfaces (session threads, composer, tool calls, diffs, plans):
a quiet chat column, monospace where content is code, progress shown inline, never in modals.
Both share one token set and one theme.

## Rules that must not be broken

- **Dense but calm**: one accent, soft low-contrast borders, tonal steps instead
  of shadows. Content is brighter than the sidebar. Rows are single-line.
- **Tokens only**: components use semantic tokens (`bg-level-0..3`,
  `text-primary..quaternary`, `border-primary/secondary`, `accent`), never hex,
  `rgb()`, `bg-[#…]` or raw shadows/durations. Themes are generated (base,
  accent, contrast) in OKLCH; `ThemeScope` re-derives tokens for nested
  surfaces; portals must inherit the scope.
- **Components own their look**: variants via `cva`; `className` on shared
  components is layout only; use `twMerge`; no `!important` in components.
- **One hover/press utility**: hover-in instant, hover-out fades 150 ms.
- **Keyboard parity**: every action has a command-registry entry (`id, title,
  keys, when, run`) that feeds ⌘K, context menus, tooltips and the `?` sheet.
  Icon-only buttons have a tooltip with the shortcut and an accessible name.
- **Optimistic + undo**: no spinners under 300 ms, no animation on route
  changes or list loads, undo toast instead of confirm dialogs (confirm only
  irreversible actions).
- **Agents are marked and visible**: agent badge on every avatar, Assignee and
  Agent shown as two fields, session card with Stop. Agent content uses the
  same components as human content.
- **Status icons differ by shape, not only color.** Labels are 6 px dots,
  never pills. Red/green only for errors/success.
- Todos, acceptance criteria and input requests use the sidebar property-row
  pattern (32 px rows), never cards or form controls.

## Which reference to read

Section numbers (§) in the references keep the original numbering.

| Task | Read | § |
|---|---|---|
| Why: Linear Method, interface and process principles, evidence legend | `principles.md` | 1 |
| App shell, header, sidebar, side panel, density | `layout.md` | 2 |
| Detail page pattern (breadcrumb, title, progress, tabs, aside), no duplicate info or filler labels | `detail-pages.md` | – |
| Theme generator, token tiers, hex reference values, status/priority colors | `color-and-theming.md` | 3 |
| Fonts, text scale, spacing, heights, radius, shadows | `typography-space-elevation.md` | 4, 5 |
| Icon set, durations, easing, motion rules | `icons-and-motion.md` | 6, 7 |
| Keyboard, context menus, filters/display, inbox, feedback, item rows (todos/AC/input needed) | `interaction-patterns.md` | 8 |
| Agent badge, delegation display, session card, elicitations | `agents-in-ui.md` | 9 |
| Lint rules, dev toolbar, accessibility, new view/component/merge checklists | `implementation-rules-and-checklists.md` | 10-12 |

Related: `docs/ui/components/` (which registry component), `docs/spec/`
(what the feature does), `docs/stack/`.

## Done

The change passes the checklists in `implementation-rules-and-checklists.md`:
checked in light, dark and high-contrast, at ≤ 900 px and with the sidebar
collapsed, with no raw colors and keyboard parity.
