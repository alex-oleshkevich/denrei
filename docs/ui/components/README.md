# UI components

For every planned page: which registry component covers each need and what is
left to write ourselves. Checked against registry indexes on 2026-11-12. Style
is shadcn `base-nova` (Base UI primitives). Look and behavior rules are in the
`docs/ui/design/`.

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
| Spell UI | `@spell` | n/a (mostly motion/marketing) | `copy-button`, `kbd` at most; the `docs/ui/design/` bans decorative motion in work views |

**Rules**
1. Prefer, in order: shadcn → Dice/ReUI/tablecn/drift-ui (Base builds) → coss → Kibo (primitive-free only) → write our own.
2. Installed code is third-party and never edited: `shadcn add` writes the files and nobody touches them. `just ui-add` installs into `packages/kit`, which imports by relative path only: change the `@/components/ui/...` imports the CLI writes to `./...`, the one allowed edit. Theme them only through the CSS variables in `packages/kit/src/index.css` (`docs/ui/design/color-and-theming.md` §3).
3. Two registries offering the same widget: pick one per widget, record it here, delete the other.
4. Kibo components with Radix refs (editor 10, dialog-stack 11, tree 9, mini-calendar 7, snippet 3…) are **not** installed. A Base equivalent is listed for each.

Legend: **S** shadcn · **AI** AI Elements · **D** Dice · **R** ReUI · **T** tablecn · **Dr** drift-ui · **C** coss · **K** Kibo · **Sp** Spell · **★ build** our code.

## Which reference to read

| Task | Read |
|---|---|
| Component for app shell, sidebar, ⌘K, menus, toasts, pickers, chips, issue row | `shared-foundations.md` (§2) |
| Components for one page (auth, inbox, lists, board, issue, epics, releases, agents, wiki, search, triage, settings, dev toolbar) | `pages.md` (§3) |
| Things with no registry answer (registry, theme generator, icons, issue row, Tiptap, live sync) | `build-ourselves.md` (§4) |
| Copying a component or feature from the prototype (`../tasktracker/ui`): order, layers, what to fix | `porting.md` |
| `shadcn add` commands for the first batch and later batches | `install-plan.md` (§5) |

Related: `docs/ui/design/` (tokens, behavior), `docs/stack/` (frontend libraries).

## Done

Every new component came from the preferred source for that widget, is themed through `packages/kit/src/index.css` only, uses `render=` (not `asChild`), and the other
registry's duplicate of the same widget is not installed.
