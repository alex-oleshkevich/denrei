# Pages (wiki)

Original spec sections: §4.6. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

### 4.6 Pages (wiki) — P0
**Break down into issues** (P1, page menu and ⌘K) turns a spec page into issues through the Assistant breakdown card (`assistant.md` §4.17).

Nested, linked pages in each project and in one workspace Wiki; each home opens its page list.
- A page lists its subpages in sibling order under its body, each a link row, followed by "Add subpage".
- In the page list, drag a page by its emoji onto the middle of another page to make it that page's last subpage, or onto a row's top or bottom edge to place it beside that row under its parent. "Move up", "Move down" and "Move to" do the same without a pointer.
- Favorites (personal); subpages in any order; recently viewed is P1.
- Block editor: headings, lists, task lists, tables, code (syntax hl), mermaid, callouts, images/files, dividers, toggles; slash menu; drag handle.
- `[[` inserts a `[[page:<id>]]` link; chips show the current title; Linked from on every page; agents may write `[[page:Title]]`, resolved on write.
- Live mentions: `@user`, `@agent`, `KEY-123` chips render live status; `/issue-list` embed of a saved filter (P1); mentions in pages notify nobody.
- Pages attach to epics (many to many); releases later.
- Version history — History epic (P1).
- Markdown import/export (single page, whole tree as folder) — P1.
- Single editor with a body version check and a conflict banner; co-editing is the Collaboration epic (P2).
- Trash: a trashed page is deleted after 30 days, or at once with Delete forever; files are claimed by the page; Go to page searches the full text.
