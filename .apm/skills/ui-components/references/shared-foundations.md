# Shared foundations (used on many pages)

Original sections: §2. Section numbers (§) keep the original numbering. The legend and the compatibility rule are in `SKILL.md`.

## 2. Shared foundations (used on many pages)

| Need | Source | Component |
|---|---|---|
| App shell, sidebar (collapsible, resizable groups) | S | `sidebar`, `resizable`, `scroll-area`, `collapsible` |
| Workspace switcher | S | `sidebar` header + `dropdown-menu` + `avatar` |
| ⌘K command menu with nested pages ("Change status →") | S + D | `command` + D `command-stack` |
| Shortcut hints | S | `kbd` (Sp `kbd` not needed) |
| `?` shortcut sheet | Dr | `shortcut-cheatsheet` |
| Context menus | S | `context-menu` (verify Base UI submenu pointer grace; ★ safe-triangle only if lacking) |
| Tooltips, popovers, dialogs, sheets | S | `tooltip`, `popover`, `dialog`, `sheet`, `alert-dialog` |
| Toast with undo | S | `toast` (Base UI toast, action button) |
| Empty states | S | `empty` |
| Property rows / list items | S | `item` |
| Buttons, groups, inputs | S | `button`, `button-group`, `input-group`, `field`, `toggle-group` |
| Spinner / skeleton | S | `spinner`, `skeleton` |
| Avatars + stacks | S + D | `avatar` + D `avatar-group` |
| Label chips overflow ("+3") | D | `badge-overflow` |
| Relative time with exact-time hover | D | `relative-time-card` |
| Inline rename (titles, view names) | D | `editable` (alt Dr `inline-edit`) |
| Date picker | S | `date-picker`, `calendar` (+ `chrono-node` text parsing ★) |
| Combobox / multi-select pickers (assignee, labels, epic, release) | S | `combobox` (multi) |
| Color picker / swatch (labels, theme) | D | `color-picker`, `color-swatch` |
| Emoji picker (reactions, page icons) | R | `emoji-picker` |
| Code block | S | `code-block` |
| Offline / system banner | D | `banner` |
| Theme toggle | ★ build | generator UI is ours (ui-design skill, `references/color-and-theming.md` §3) |
| Status / priority / entity icons | ★ build | custom SVG set |
| **Issue row** (ID, status, title, labels, release reach, assignee/agent, date) | ★ build | composed from `item`, `badge`, `avatar-group`, `badge-overflow` |
| **Property chip** (click → picker, keyboard letter) | ★ build | `popover` + `combobox` + command registry |
| Command registry (hotkeys → ⌘K → context menu → tooltip) | ★ build | on TanStack Hotkeys |
