# Install plan (first batch)

Original sections: §5. Section numbers (§) keep the original numbering. The legend and the compatibility rule are in `SKILL.md`.

## 5. Install plan (first batch, E2)
```bash
# shadcn base-nova primitives
pnpm dlx shadcn@latest add sidebar resizable scroll-area command context-menu dropdown-menu popover tooltip dialog sheet alert-dialog toast empty item kbd button-group input-group field toggle-group spinner skeleton avatar badge combobox calendar date-picker tabs switch select slider progress chart code-block trace marker
# registries (style resolves to base-nova)
pnpm dlx shadcn@latest add @diceui/command-stack @diceui/avatar-group @diceui/badge-overflow @diceui/relative-time-card @diceui/editable @diceui/action-bar @diceui/kanban @diceui/sortable @diceui/timeline @diceui/stat @diceui/status
pnpm dlx shadcn@latest add @reui/filters @reui/tree @reui/emoji-picker
pnpm dlx shadcn@latest add @tablecn/data-table
pnpm dlx shadcn@latest add @drift-ui/shortcut-cheatsheet @drift-ui/saved-views @drift-ui/notification-inbox
```
Later batches follow the epics (E8: AI Elements; E11/E12: gantt, stepper; E15: selection-toolbar, scroll-spy, file-upload, diff-viewer; settings: secret-field, json-viewer, key-value-editor, permission-matrix).
