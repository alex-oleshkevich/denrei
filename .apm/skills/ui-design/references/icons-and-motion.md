# Icons and motion

Original design sections: §6, §7. Section numbers (§) keep the original numbering; see the map in `SKILL.md`.

## 6. Icons
- [L] Fewer and smaller. Use icons where they make things recognizable at a glance (status, priority, entity type), not as decoration. No colored icon backgrounds.
- [ours] `lucide-react` for UI glyphs, at 14 px in rows and 16 px in the sidebar/header, stroke 1.5. Custom SVG set for status, priority, entity types (issue, epic, release, component, page, agent).
- Icon-only buttons always have a tooltip that shows the shortcut.

---

## 7. Motion
- [site] Base durations: `--transition-duration: 100ms` (hover, color), `--duration: 180ms` (open/close). Easing from the Penner set; default **ease-out-quad** `cubic-bezier(.25,.46,.45,.94)`, enter **ease-out-expo** `cubic-bezier(.19,1,.22,1)`.
- [L] **Consistency is the rule**: Quality Wednesdays began with three buttons, one of which darkened instantly on hover-out instead of fading over 150 ms. Every hover state fades out over the same duration.
- [ours]:
  - Hover-in is instant (0 ms) and hover-out takes 150 ms, so the UI feels snappy but not flickery.
  - Menus and popovers scale from 0.98 to 1 plus a fade over 120 ms. Exit is faster than enter.
  - **No animation on route changes, list loads, or optimistic updates.** Content appears; it doesn't transition in.
  - Honor `prefers-reduced-motion`: drop scale/translate and keep opacity.
- [L] Hover and press go through one shared mixin: `:hover` on pointer devices, `:active` on touch.
