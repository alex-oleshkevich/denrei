---
name: ui-components
description: >-
  Which UI component to install or build for each Denrei page. Use it
  before adding any component with `shadcn add`, picking a registry (Dice UI,
  ReUI, tablecn, drift-ui, coss, Kibo, AI Elements), building a page (inbox,
  issue list, board, issue page, epics, releases, agents, wiki, search,
  triage, settings, dev toolbar) or porting a Radix component to Base UI.
  Triggers: "which component for X", "install a kanban", "asChild vs render",
  "base-nova", "registry".
---

# UI components

For every planned page: which registry component covers each need and what is
left to write ourselves. Checked against registry indexes on 2026-11-12. Style
is shadcn `base-nova` (Base UI primitives). Look and behavior rules are in the
`ui-design` skill.

## 1. Compatibility rule (read first)

The template uses shadcn style **`base-nova`** (Base UI primitives; the polymorphic prop is `render=`, not `asChild`). A registry component works unchanged only if it ships a Base UI build or uses no primitive at all.

| Registry | Namespace (built into shadcn CLI) | Base UI build? | Verdict |
|---|---|---|---|
| shadcn/ui | default | ✓ (`base-nova`) | primary |
| AI Elements (shadcn docs, Base UI variants) | `@ai-elements` | ✓ base variants listed on ui.shadcn.com | agent session UI |
| Dice UI | `@diceui` (`/r/{style}/…`) | ✓ `base-nova` (imports `@base-ui/react`, verified on kanban) | primary for app widgets |
| ReUI | `@reui` (`/r/{style}/…`) | ✓ `base-nova` (`render=`, verified on filters) | filters, gantt, tree, emoji, data-grid |
| tablecn | `@tablecn` (`/r/{style}/…`) | ✓ `base-nova` (verified on data-table) | data table + filter builder |
| drift-ui | `@drift-ui` (`/r/{style}/…`) | ✓ `base-nova` (filter-builder, bulk-action-bar import `@base-ui`) | app-level patterns (inbox, saved views, cheatsheet…) |
| coss ui | `@coss` | ✓ built on Base UI | fallback primitives (autocomplete, number-field, meter, toolbar) |
| Kibo UI | `@kibo-ui` | ✗ Radix-flavored (`asChild` against shadcn primitives) | **only primitive-free parts** (0 refs: avatar-stack, contribution-graph, list, choicebox, kanban); others need porting |
| Spell UI | `@spell` | n/a (mostly motion/marketing) | `copy-button`, `kbd` at most; the `ui-design` skill bans decorative motion in work views |

**Rules**
1. Prefer, in order: shadcn → Dice/ReUI/tablecn/drift-ui (Base builds) → coss → Kibo (primitive-free only) → write our own.
2. Installed code is ours: after `shadcn add`, restyle to semantic tokens (ui-design skill, `references/color-and-theming.md` §3) and pass Biome design rules before merge.
3. Two registries offering the same widget: pick one per widget, record it here, delete the other.
4. Kibo components with Radix refs (editor 10, dialog-stack 11, tree 9, mini-calendar 7, snippet 3…) are **not** installed. A Base equivalent is listed for each.

Legend: **S** shadcn · **AI** AI Elements · **D** Dice · **R** ReUI · **T** tablecn · **Dr** drift-ui · **C** coss · **K** Kibo · **Sp** Spell · **★ build** our code.

## Which reference to read

| Task | Read |
|---|---|
| Component for app shell, sidebar, ⌘K, menus, toasts, pickers, chips, issue row | `${CLAUDE_SKILL_DIR}/references/shared-foundations.md` (§2) |
| Components for one page (auth, inbox, lists, board, issue, epics, releases, agents, wiki, search, triage, settings, dev toolbar) | `${CLAUDE_SKILL_DIR}/references/pages.md` (§3) |
| Things with no registry answer (registry, theme generator, icons, issue row, Tiptap, live sync) | `${CLAUDE_SKILL_DIR}/references/build-ourselves.md` (§4) |
| Copying a component or feature from the prototype (`../tasktracker/ui`): order, layers, what to fix | `${CLAUDE_SKILL_DIR}/references/porting.md` |
| `shadcn add` commands for the first batch and later batches | `${CLAUDE_SKILL_DIR}/references/install-plan.md` (§5) |

Related skills: `ui-design` (tokens, behavior), `tech-stack` (frontend libraries).

## Done

Every new component came from the preferred source for that widget, is
restyled to semantic tokens, uses `render=` (not `asChild`), and the other
registry's duplicate of the same widget is not installed.
