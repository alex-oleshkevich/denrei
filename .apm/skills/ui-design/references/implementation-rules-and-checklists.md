# Implementation rules, accessibility, checklists

Original design sections: §10, §11, §12. Section numbers (§) keep the original numbering; see the map in `SKILL.md`.

## 10. Implementation rules (stack)

Linear moved from styled-components to StyleX (1,000+ PRs) for two reasons: runtime style injection cost (20–35% main-thread CPU on heavy views), and "styling at a distance". Patterns like `styled(Button)` let anyone restyle a component from outside, which caused a long tail of regressions after the redesign. Their rule set maps to our Tailwind + shadcn stack like this [ours]:

1. **Components own their look.** Variants go through `cva`. `className` on shared components is for **layout only** (margin, position, width, grid placement). Enforce with a lint rule; justify any exception inline.
2. **Tokens only.** No hex, `rgb()`, arbitrary Tailwind colors (`bg-[#…]`), or raw shadow/duration values in components. Lint enforced.
3. **One hover/press utility** (`interactive` variant: hover on pointer, active on touch, shared durations).
4. **No multi-value shorthand overrides** that silently drop a component's own spacing; use `twMerge` everywhere `className` is merged.
5. **Escape hatch**: global selectors and third-party DOM (e.g. the Tiptap editor) get a scoped CSS file, never `!important` in components.
6. **Themed portals**: anything rendered via portal (menus, toasts, tooltips) must inherit the nearest `ThemeScope`.
7. **Agent-friendly codebase**: small, explicit component contracts; every shared component has a one-line usage comment and a story/demo route.

### 10.1 Dev toolbar [L → ours]
In development and for staff, a toolbar inside the app with:
- feature flag toggles, for one-click before/after comparison;
- a live theme tweaker (base/accent/contrast + per-token L/C/H) that exports JSON;
- density and contrast presets;
- a counter of design-rule violations on the current page (e.g. raw colors detected).

---

## 11. Accessibility [ours, L where noted]
- Contrast slider gives high-contrast themes [L]. Generated themes must hit WCAG AA for `text-primary` and `text-secondary` on every bg level at the default contrast. A unit test checks this on the generator.
- Visible focus ring (`accent`, 2 px, offset 1 px) on keyboard focus only (`:focus-visible`).
- Full keyboard parity (§8.1). Every icon-only control has an accessible name.
- `prefers-reduced-motion` and `prefers-contrast: more` respected.
- Don't use color alone: status icons differ by shape, not just hue.

---

## 12. Checklists

**New view**
- [ ] Works in list, board (if applicable), split, and peek; empty, loading, error, 1-item and 10k-item states.
- [ ] Header actions in the fixed order; filter/display bar only if supported.
- [ ] Every action has a command-registry entry, shortcut, and context-menu item.
- [ ] No layout shift on load; virtualized if it can grow unbounded.

**New component**
- [ ] Uses semantic tokens only; renders correctly inside a nested `ThemeScope` (selected row, menu).
- [ ] Hover/press via the shared utility; hover-out fades over the shared duration.
- [ ] `className` restricted to layout; variants via `cva`.
- [ ] Keyboard operable, focus-visible ring, accessible name.

**Before merge (UI)**
- [ ] Checked in light, dark, and high-contrast themes.
- [ ] Checked at narrow width (≤ 900 px) and with the sidebar collapsed.
- [ ] Compared against `main` with the dev-toolbar flag toggle when changing existing UI.
