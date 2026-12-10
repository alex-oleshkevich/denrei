# What Denrei pages can take from Notion

Status: proposal, 2026-12-10. Nothing here is approved. Items that add a column, a table or a package
need the user's approval before any work starts.

Already decided and out of scope here: the text column gets Notion's default width (720 px), and each page
gets a "Full width" switch in the page menu. That work is in progress in the tree.

Every Notion fact has a tag:

- **M**: measured on 2026-12-10 in a real browser (brr, no sign-in), from computed styles, Notion's own CSS
  rules or a screenshot.
- **S**: sourced from the Notion help center. The links are in "Sources".
- **A**: assumed. The public view does not show it, and no source states it.

Public `notion.site` pages are read-only. They do not show the editor chrome: the "Add icon" row, block
handles, the editor "•••" menu and comments. Those facts are S or A.

Denrei line numbers are at commit `7b5e0f5`.

## 1. What Notion does

### Page width and padding

Notion lays out a page on a three-column CSS grid: margin, content, margin (M, the `.layout` rules).

| Layout | Content column | Side margin | At 1280 (M) | At 1920 (M) |
|---|---|---|---|---|
| Default | `minmax(auto, 720px)` | `minmax(96px, 1fr)` | 720 px, margins 272.5 px | 720 px, margins 592.5 px |
| Full width (`layout-wide`) | `1fr` | 96 px | 1073 px | 1713 px |
| Phone (`layout-phone`) | `1fr` | 18 px | n/a | n/a |

- The widths above are for the scroll area. It is 15 px narrower than the window because of the scroll bar (M).
- Blocks have 2 px side padding inside the column. The title has 8 px (M).
- On a phone (390 px, phone user agent, page reloaded) the margin is 18 px, the content 354 px and the title
  28 px (M). The reading-typography plan says that Notion keeps 96 px margins at 375 px. That was a desktop
  page in a narrow window, not the phone layout.

### Page header

- With no icon and no cover, the title sits 84 px below the top bar. The header row above it has 80 px top
  padding (M).
- An image icon is 140 × 140 px. It is inset 8 px, like the title, and sits 96 px below the top bar (M).
- Title: 40 px, weight 700, line height 1.2 (M). On a phone it is 28 px (M).
- When you move the pointer over the header, a row with "Add icon", "Add cover" and "Add comment" appears.
  The row is hidden at other times (S). The text color is the tertiary text color (M, from the row's inline
  style). The cover can come from a gallery, an upload, a link or Unsplash (S).
- The cover height was not measured: no reachable public page had a cover (A: about 30% of the window height).

### Top bar

- Height 44 px (M). On the left, the breadcrumb: an 18 px icon and the page title, starting at x = 12 (M).
- Public view, on the right: Search, Share, "More actions" (•••), and a sign-up button. The buttons are
  28 px high (M).
- The public "•••" menu holds only "Sign up or log in", "Report page" and "Cookie settings" (M).
- In the editor, the bar also shows the edit time, Share, comments, updates and a favorite star (A).

### Page "•••" menu (editor)

- A group "Appearance & layout": font "Default", "Serif" or "Mono"; "Small text"; "Full width"; "Table of
  contents"; "Page discussions"; "Inline comments" (S).
- Other items: Move to, Duplicate, Version history, Move to Trash, Import, Export, Present, Translate,
  Turn into wiki (S).
- "Serif" loads the Lyon Text web font, and "Mono" loads iA Writer Mono. Both `@font-face` rules are in the
  page CSS (M).
- "Lock page" stops edits to the page content (A: the help article returned 404).
- "Small text" sets the body to 14 px (A).

### Outline on the right edge

- A column of short dashes sits on the right edge of the page, one dash per heading (M). Dashes are 2 px high:
  16 px for a top-level heading, 12 px for a sub-heading (M). The dash of the section in view is darker (M).
- On hover, a panel opens with the headings as links (M). The panel is about 232 px wide, the text is 13 px,
  each row is 25 px high, and sub-headings are indented 12 px (M). The current section is blue (M).
- Notion shows the outline by default when a page has two or more headings. "Table of contents" in the
  "•••" menu turns it off (S).
- Screenshot: `outline-hover-1280.png`.

### Table of contents block

- Inserted with `/table of contents` or `/toc` (S).
- It lists the headings of the page as links: 14 px, gray text, rows 30 px high, 24 px indent per level (M).
- Each link points at `#<block id>`, and a click scrolls to the heading (M).

### Block handles

- A pointer over a block shows "+" (add a block below) and "⋮⋮" (drag, and the block menu) in the left
  margin (A).
- The "⋮⋮" menu has Comment, Copy link to block, Turn into, Color and Delete (S). `Cmd+D` duplicates the
  selected blocks (S).

### Comments

- Page discussion: "Add comment" in the header starts a thread at the top of the page (S).
- Inline comments: select text and choose "Comment", or press `Cmd+Shift+M` (S). The threads show in the
  right margin beside their text by default; "Minimal" shows only icons (S).
- A thread is resolved one at a time and can be reopened (S).

### Backlinks and edit info

- Backlinks show as "{#} backlinks" near the title and open on hover (S).
- Version history is in the "•••" menu and keeps 7 to 90 days by plan (S).
- No page-level word count. Word count shows only for selected blocks (S).

## 2. What Denrei pages have today

| Area | Denrei now | Code |
|---|---|---|
| Text column | `doc-column`: 608 px plus 40 px padding at `@2xl`, 16 px padding below it. Becoming 720 px with a full-width variant (in progress) | `packages/kit/src/index.css:179`, `:297-299` |
| Space above the title | 32 px (`pt-8`) | `ui/src/features/pages/PageDocument.tsx:88` |
| Icon | a 48 px emoji tile above the title. With no icon it shows a smile-plus glyph on every page, always | `PageDocument.tsx:106-113`, `packages/kit/src/components/app/emoji-picker.tsx:104-113` |
| Title | 32 px, weight 600, a textarea. F2 renames | `PageDocument.tsx:115-158`, `index.css:140-143`, `ui/src/commands/registry.ts:164-170` |
| Cover | none | `database/migrations/0001_01_01_000027_create_pages_tables.rs:5-18` |
| Top bar | breadcrumbs with a crumb menu per ancestor; Favorite, "Go to page", the page menu | `ui/src/features/pages/PageScreen.tsx:257-349` |
| Page menu | Rename, New subpage, Move to…, Copy link, Go to page…, Move to trash | `ui/src/features/pages/PageMenu.tsx:22-30` |
| Properties | a right column: Created, Edited (time ago), author, Epics, Linked from. On narrow screens it is a closed "Properties" bar above the title | `PageScreen.tsx:354-398`, `ui/src/features/pages/PageAside.tsx:20-85`, `packages/kit/src/components/app/responsive.tsx:105` |
| Subpages | link rows under the body, then "Add subpage" | `ui/src/features/pages/Subpages.tsx:140-159` |
| Outline | `OutlineMinimap` is built in the kit with stories, but no screen mounts it. Plan AC-9 asks for it | `packages/kit/src/components/app/outline.tsx:16-59`, `docs/plans/pages.md:585-594` |
| Heading links | headings have no `id`, so a link cannot point at a section | `packages/denrei-editor/src/` (no anchor code) |
| Table of contents block | none in the slash menu | `packages/denrei-editor/src/slash-items.tsx:55-177` |
| Block handle | a grip only, 24 px left of the block. Menu: Turn into, table actions, Duplicate, Move up, Move down, Delete block. `Cmd/Ctrl+Alt+M` opens it | `packages/denrei-editor/src/block-handle.tsx:105-110`, `:172`, `:182-257` |
| Comments | none on pages. Issues have `comments`, epics have `epic_comments` | `database/migrations/0001_01_01_000012_create_comments_tables.rs`, `…000029_add_epic_activity_and_comments.rs:16` |
| Copy page link | in the menu and in ⌘K, no hotkey | `ui/src/commands/registry.ts:180-187` |
| Lock, duplicate, small text, fonts | none | `PageMenu.tsx:22-30` |
| History, Markdown export | planned, P1 | `docs/spec/pages-wiki.md:16-17` |

### Gaps

1. No outline, although the kit component exists and AC-9 asks for it.
2. No way to link to a section of a page.
3. An empty icon tile shows on every page that has no icon. Notion hides "Add icon" until the pointer is
   over the header.
4. No table of contents block.
5. No comments on pages, so a spec cannot be reviewed on the page.
6. No Duplicate, so a page cannot serve as a template.
7. No Lock, so a reference page can be changed by accident, by a person or by an agent.
8. The block handle has no "+" and no "Copy link".
9. On a phone the title stays at 32 px, and the closed "Properties" bar comes before the title.
10. No "Small text" for dense reference pages.

## 3. Proposed improvements

Sizes: **S** is about a day, **M** a few days, **L** a week or more. "Schema" and "New package" both need the
user's approval first.

| # | Improvement | What Notion does | What we change | User value | Size | Schema | New package |
|---|---|---|---|---|---|---|---|
| 1 | Outline on the right edge | Dashes per heading on the right edge; hover opens a panel of links; on by default with 2 or more headings (M, S) | Mount the kit `OutlineMinimap` in the page's main column, in the right margin, from `@4xl/main` up. Headings come from the editor DOM; an `IntersectionObserver` marks the section in view. Hidden below 2 headings and on phones. Keyboard: the panel opens on focus, Tab moves through the links | Find and jump to a section of a long spec without scrolling | S | No | No |
| 2 | Links to headings | TOC links and "Copy link to block" use `#<block id>` (M, S) | Give each heading an `id` from its text (a slug, with `-2`, `-3` for repeats). Opening `…/pages/<slug>-<id>#<heading>` scrolls to it. Add "Copy link" to the block menu of a heading. Markdown keeps no ids, so the link breaks when the heading text changes | Point a teammate or an agent at one section from an issue or a chat | S | No | No |
| 3 | Quiet page header | "Add icon", "Add cover", "Add comment" appear only on hover (S) | With no icon, show a text button "Add icon" above the title, visible on hover of the header and on keyboard focus only. With an icon, keep today's tile | Less noise on every page without an icon; the title starts higher | S | No | No |
| 4 | Comments on pages | Page discussion at the top; inline comments on selected text, in the right margin; resolve and reopen; `Cmd+Shift+M` (S) | Phase 1: a discussion under the page body, with the comment editor that issues use. Phase 2: comments on selected text, with a mark in the text and the thread in the right margin; Resolve and Reopen; `Mod+Shift+M`. Agents comment through MCP | Review a spec on the page, with people and agents, instead of in a chat | L | Yes: a `page_comments` table (and later an anchor column) | No |
| 5 | Duplicate page | "Duplicate" in the "•••" menu (S) | "Duplicate" in the page menu and ⌘K. It copies the title ("… copy"), the icon and the body into a new page beside the original and opens it. Files in the body must get their own copies or stay shared; decide before the build | Use a page as a template for specs and runbooks | M | No | No |
| 6 | Lock page | "Lock page" stops edits (A) | "Lock page" / "Unlock page" in the page menu. A locked page opens read-only, with "Locked" beside the title in text and an icon. MCP writes to a locked page fail with a clear error | Keep reference pages and agent guidance safe from accidental edits | M | Yes: `pages.locked boolean not null default false` | No |
| 7 | Table of contents block | `/toc` inserts a list of heading links: 14 px, gray, 30 px rows, 24 px indent (M) | A "Table of contents" slash item that renders the headings as links, reusing the code of #1 and #2. It needs a Markdown form that agents can read and write, for example a line `[[toc]]`. That is a change to the Markdown contract | A visible contents list at the top of long pages, also in exports | M | No | No |
| 8 | Block handle "+" and "Copy link" | "+" adds a block; "⋮⋮" has Comment, Copy link to block, Turn into, Color, Delete (A, S) | Add a "+" button beside the grip that inserts an empty paragraph below and opens the slash menu. Add "Copy link" for headings (from #2), and "Comment" once #4 exists. Menu items stay text only | Add a block between others with the pointer; fewer steps to share a section | S | No | No |
| 9 | Phone page layout | Phone: 18 px margins, 28 px title, nothing before the title (M) | On a narrow main column, the title is 28 px. The closed "Properties" bar moves below the body on pages (drop `asideFirstWhenStacked` there) | The text starts at the top of the screen on a phone | S | No | No |
| 10 | Small text | "Small text" toggle in the "•••" menu (S) | A "Small text" check item in the page menu. The body of that page uses the compact rich text variant (14 px) | Dense reference pages, such as tables and checklists, fit on one screen | S | Yes: `pages.small_text boolean not null default false` | No |

### Not proposed

- **Cover images.** They are decorative chrome, they need a column and file storage, and the rules ask to show
  only what the user needs to act.
- **Serif and Mono fonts.** Serif needs a new web font (a new package or asset, which needs approval). The
  reading-typography plan already rejected a new font.
- **A backlink count under the title.** Counts beside headings break the rules. "Linked from" stays in the
  properties column.
- **Version history and Markdown export.** Already planned as P1 (`docs/spec/pages-wiki.md:16-17`).
- **Word count and "Last edited by".** Notion has no page word count either. `updated_by` was left out on
  purpose: History will record editors (`docs/plans/pages.md:128`).
- **Page width and Full width.** Already decided.

## 4. Recommendation: do these 3 next

1. **Outline on the right edge (#1).** The kit part is done, the approved plan asks for it, and it is the
   largest gain for long specs. Size S, no approval needed.
2. **Links to headings (#2).** It shares the heading code with #1, and it lets issues, comments and agents
   point at one section. Size S, no approval needed.
3. **Quiet page header (#3).** It removes an empty tile from every page without an icon, beside the new
   720 px column. Size S, no approval needed.

The three fit in one batch: one verify, one deploy, one live test. After them, the most valuable next step is
**comments on pages (#4)**. It needs a plan and the user's approval for the `page_comments` table.

## Sources

Notion pages measured (public, no sign-in, 2026-12-10):

- Default width, table of contents block, phone layout: https://stream-wiki.notion.site/Stream-Go-10-Week-Backend-Eng-Onboarding-625363c8c3684753b7f2b7d829bcd67a
- Full width, image icon, outline, top bar, public "•••" menu: https://thomasfrank.notion.site/Free-Notion-Templates-Resources-7f7782ee5e77473fb723d5d5461b2daa
- Two `notion-templates.notion.site` and `bensomething.notion.site` pages returned a Cloudflare check. They
  were not used.

Notion help center:

- Fonts, Small text, Full width, icons, covers, outline toggle: https://www.notion.com/help/customize-and-style-your-content
- Comments, page discussions, inline comments, resolve: https://www.notion.com/help/comments-mentions-and-reminders
- Backlinks, Copy link to block: https://www.notion.com/help/create-links-and-backlinks
- Table of contents block and the page outline: https://www.notion.com/help/columns-headings-and-dividers
- Duplicate, Version history, Trash: https://www.notion.com/help/duplicate-delete-and-restore-content
- Shortcuts (`Cmd+Shift+M`, `/toc`, `Cmd+D`, `Cmd+L`): https://www.notion.com/help/keyboard-shortcuts
- Lock page: https://www.notion.com/help/lock-pages returned 404, so the lock facts are assumed.

Screenshots (scratchpad, not in the repo), in `/tmp/claude-1000/s/989514860447/scratchpad/notion/`:
`default-1280-light.png`, `fullwidth-1280-light.png`, `fullwidth-1920-light.png`, `outline-hover-1280.png`,
`default-390-phone-light.png`, `public-more-menu-1920.png`.

Denrei: `docs/spec/pages-wiki.md`, `docs/plans/pages.md`, `docs/plans/reading-typography.md` and the files
cited in section 2.
