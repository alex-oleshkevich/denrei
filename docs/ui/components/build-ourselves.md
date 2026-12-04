# What we build ourselves

Original sections: §4. Section numbers (§) keep the original numbering. The legend and the compatibility rule are in `SKILL.md`.

## 4. What we build ourselves (the real UI work)

1. **Command registry** (TanStack Hotkeys → ⌘K / context menu / tooltips / cheatsheet).
2. **Theme generator + `ThemeScope`** (OKLCH, nested re-derivation, themed portals).
3. **Status / priority / entity icon set.**
4. **Issue row, issue card, property chips, display-options popover, grouped list on TanStack Table.**
5. **Tiptap editor assembly**: node views (mentions, wikilinks, callouts, mermaid), slash menu, markdown round-trip.
6. **Agent session card** composition (AI Elements parts + our state/stop/elicitation wiring).
7. **Environment reach**, PR/CI cards, readiness and train views.
8. **Live-sync layer** (WS → TanStack DB collections).

Everything else is installed and themed through CSS variables, never edited.
