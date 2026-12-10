# Reading typography: make documents easy to read

Status: approved by the user on 2026-12-10, all parts, including the dark text colors.

The user says that pages, issue descriptions and everything else that the editor renders are hard to
read, while Notion "is a pleasure to read". This plan measures our text, measures Notion's, checks
both against published research, and proposes token changes for the design system.

Every value has a tag:

- **M**: measured on 2026-12-10, with computed styles from a real browser (brr) or with pixels from
  a screenshot.
- **S**: sourced. The link is in "Sources" at the end.

## What we measured

Our text: the "LT read" page and the issue LTU-3 on https://dev.denrei.dev, with the same Markdown
(headings, lists, a quote, inline code, a code block, a link, a task list and long paragraphs). The
page and the issue are deleted again.

Notion: the user's screenshot `/tmp/notion.png` (dark, about 125% display scale, so every pixel
value is divided by 1.25), and two public Notion pages read with computed styles:
[Stream's onboarding page](https://stream-wiki.notion.site/Stream-Go-10-Week-Backend-Eng-Onboarding-625363c8c3684753b7f2b7d829bcd67a)
in light and dark, and [a page with a code block](https://efficiencyfollow.notion.site/Notion-linux-dd6ada7662e8480c931fa4b9a74db4b7).

### Findings

| Property | Denrei now (M) | Notion (M) | Research range (S) |
|---|---|---|---|
| Font | Inter Variable, opsz on, weight 450, `antialiased` | System stack (`ui-sans-serif, -apple-system, Segoe UI, Helvetica…`), weight 400, smoothing `auto` | x-height sets the apparent size more than the point size; faces vary 0.28 to 0.58 of the body (Legge & Bigelow 2011) |
| Body size and line height | 15 px / 24 px (1.6) | 16 px / 24 px (1.5) | 15 to 25 px, 1.2 to 1.45 (Butterick); readability rises up to 18 pt (Rello 2016); Material body-large 16/24 |
| Line length at 1280 | 672 px, 97 characters per line | public page 720 px; user screenshot about 690 px and 95 to 101 characters per line | 45 to 75 (Bringhurst), 45 to 90 (Butterick), at most 80 (WCAG 1.4.8 AAA); 55 gave better comprehension than 100 (Dyson 2004) |
| Line length at 375 | 315 px, 45 characters per line | the public web page keeps 96 px side padding: 168 px, 16 characters per line, so Notion web is no reference on phones | as above |
| Space between paragraphs | 4 px (0.27 em) | 12 px (public page), about 16 px (user screenshot) | 50 to 100% of the body size (Butterick) |
| Space between list items | 2 px | 2 px | none found |
| Heading scale | h1 18, h2 16, h3 15 px, all 600; ratio to body 1.2, 1.07, 1.0 | h2 24, h3 20 px, 600; title 40 px / 700; ratio to body 1.5, 1.25 | none; the typeset skill asks for a ratio of 1.25 or more between levels |
| Space around headings | 16 px above, 4 px below | about 52 px above an h2 and 31 px below (glyph to glyph, user screenshot); 43 px above and 12 px below an h3 (public page) | none found |
| Document title | 24 px / 600 | 40 px / 700 | none |
| Body text color, light | `fg-secondary` #3e4041 on #fcfdff: 10.2:1, APCA Lc 93 | #2c2c2b on #ffffff: 14.0:1, Lc 101 | at least 4.5:1 (WCAG AA), 7:1 (AAA); APCA body Lc 75 minimum, Lc 90 preferred |
| Heading, bold and code color, light | `fg-primary` #282929: 14.3:1, Lc 100 | same color as the body | as above |
| Body text color, dark | `fg-secondary` #dfe4e9 on #111214: 14.7:1, Lc −89 | #f0efed on #191919: 15.3:1, Lc −96 | as above |
| Heading, bold and code color, dark | `fg-primary` #ffffff: 18.7:1, Lc −107 | same color as the body | APCA: above 24 px, Lc 90 is the maximum |
| Links | `brand-text` blue, underline offset 2 px. Light #1664de: 5.3:1, Lc 75. Dark #3681fe: 5.1:1, **Lc −37** | body color, underline in a muted gray (light rgba(55,53,47,0.4), dark rgba(255,255,255,0.28)) | APCA: Lc 60 minimum for content text |
| Inline code | 15 px (`font-size: inherit`) in the `ui-monospace` stack, `fg-primary` on `band`, 1 px 4 px padding | not on the sampled pages | none |
| Code block | 12 px / 19.5 px (`text-meta`), 16 px padding, radius 10 | 13.6 px (85%) / 20.4 px (1.5), radius 10, a 3% tint | none |
| Quote | 3 px left border `line-secondary`, 16 px padding, body color | not on the sampled pages | none |
| Letter spacing | −0.006 em | normal | none |
| Chrome beside the text | a properties column on pages and issues | none; a quiet outline of dashes on the right edge | none |

Our values come from these lines:

- Body size and color: `packages/denrei-editor/src/editor.css:3` (`text-body text-fg-secondary`).
  Comments and session entries use the compact variant, 14 px / 1.5: `editor.css:6-9`.
- Headings: `editor.css:11-22` (`mt-4 mb-1`, `text-subtitle`, `text-heading`, `text-body`).
- Paragraphs, lists, quotes: `editor.css:26-28`, `editor.css:38-50`, `editor.css:70-72`.
- Links, inline code, code blocks: `editor.css:35-37`, `editor.css:73-76`, `editor.css:82-89`.
- Block wrappers with `my-2`: `RichTextView.tsx:152,160,168,204,210`, `rich-block-nodes.tsx:167,255`.
- The type scale and weights: `packages/kit/src/index.css:100-126`, `:155-157`, `--font-base: 14px` at `:166`,
  font smoothing at `:227-235`.
- Text colors: `packages/kit/src/theme/generate.ts:34-51` (the ladder; dark `textMax: 1` at `:41`
  makes `fg-primary` pure white) and `:147-165`.
- The column: `max-w-3xl` with `px-10` in `ui/src/features/issues/IssueMain.tsx:61`,
  `ui/src/features/epics/EpicMain.tsx:35` and `ui/src/features/pages/PageDocument.tsx:84`.

Two gaps between the docs and the code:

- `docs/ui/design/typography-space-elevation.md:28-29` lists `text-doc-h1`, `-h2`, `-h3` (22, 18, 16)
  and `text-code` (0.9 em). None of them is in `packages/kit/src/index.css`. The editor uses
  `text-subtitle`, `text-heading` and `text-body` for headings instead.
- `max-w-doc` is used in `ui/src/features/sessions/SessionPage.tsx:63` and `SessionChat.tsx:130`, but
  `--container-doc` is not defined. The stylesheet on dev has no rule for it, so these columns have
  no maximum width.

### What makes Notion pleasant to read (M)

- One text color for the body, the headings and the links. Headings stand out by size and
  weight only.
- Paragraphs sit apart: 12 to 16 px between them, against 4 px in Denrei.
- Headings get about twice as much space above as below, so each heading binds to its section.
- Big steps between levels: the title is 2.5 times the body, h2 1.5 times, h3 1.25 times.
- Quiet links: body-colored text with a soft underline.
- A soft off-white on #191919 in dark mode, not pure white.
- Nothing beside the text column, and a lot of space above the title.
- Line length does not explain the difference. Notion's lines are as long as ours (about 98
  characters per line in the user's screenshot).

## Root causes, ranked

1. **Paragraphs almost touch.** The gap between paragraphs is 4 px, a sixth of a line. A page
   reads as one gray block, and the eye finds no resting points. Notion uses 12 to 16 px;
   Butterick recommends 50 to 100% of the body size.
2. **Headings are too close to the body.** h3 is the same size as the body, h2 is 1 px bigger, and
   h1 is 3 px bigger. A reader cannot scan a page for its sections. The heading tokens in the docs
   were never built.
3. **Small text in long lines.** 15 px at 97 characters per line is above every published limit
   (75, 80 or 90). It is also below Material's 16 px body and Notion's 16 px.
4. **Code breaks the line.** Inline code is a monospace face at full body size, darker than the
   body and on a tinted background. It looks larger and heavier than the words around it. Code
   blocks then drop to 12 px. These are two sizes that are not on the scale.
5. **Two text colors in one paragraph.** The light body is the gray `fg-secondary`, while
   headings, bold text and code are the darker `fg-primary`. The page looks uneven. In dark mode
   the headings are pure white (APCA Lc −107, above the Lc 90 maximum for large text), and blue
   links are at Lc −37, below the Lc 60 minimum.

## Proposal

The changes are tokens in `packages/kit/src/index.css` and one rule set in
`packages/denrei-editor/src/editor.css`. The general UI text (`text-ui`, 14 px) does not change, so
lists, rows, menus and the sidebar stay compact. The proposal adds no font and no dependency.

### 1. Reading text style

| Token or rule | Before | After | Screens |
|---|---|---|---|
| `--text-body` | 15 px / 1.6 (24 px) | 16 px / 1.625 (26 px), `calc(var(--font-base) + 2px)` | every `RichTextView` and `DocumentEditor` in the doc variant: page, issue, epic, issue peek, new epic dialog; also the 6 other uses of `text-body` (see Risks) |
| `--text-doc-h1` (new; in the docs, not in the code) | h1 used `text-subtitle`, 18 px | 28 px / 1.25, −0.016 em, 600 | headings in rendered Markdown and in the editor |
| `--text-doc-h2` (new) | h2 used `text-heading`, 16 px | 22 px / 1.3, −0.014 em, 600 | same |
| `--text-doc-h3` (new) | h3 used `text-body`, 15 px | 18 px / 1.4, −0.012 em, 600 | same |
| `--text-doc-title` (new) | the title used `text-title`, 24 px | 32 px / 1.2, −0.02 em, 600 | the title of the issue, epic and page main views only; the peek and settings keep `text-title` |
| `--text-code` (new; in the docs as 0.9 em) | inline 1 em, block 12 px | 0.875 em for inline code and code blocks (14 px in the doc variant) | inline code and code blocks |
| `--container-doc` (new; already used by sessions) | not defined | 45 rem (720 px, Notion's default): about 92 characters per line at 16 px | the text column of pages, issues and epics; the session page and chat that already use `max-w-doc` |

The ratios to the body are 1.125, 1.375, 1.75 and 2.0. The title keeps weight 600: the weight rules
say that text never looks heavy.

The column: the article in `IssueMain.tsx:61`, `EpicMain.tsx:35` and `PageDocument.tsx:84` changes
from `w-full max-w-3xl` to `box-content max-w-doc`. The padding then sits outside the 720 px measure.

The user chose Notion's width (45 rem, 720 px) on 2026-12-10; the 38 rem above was the first draft.

### 2. Block spacing

`editor.css` sets one size variable on the rich text root: `--doc-size: var(--text-body)`, and
`var(--text-ui)` in the compact variant. All block spacing derives from it, so comments get the same
rhythm at their smaller size. One rule (`> * + *`) replaces the per-element `my-*` margins and the
`my-2` classes on the block wrappers.

| Space | Before | After (16 px body) | Rule |
|---|---|---|---|
| Between blocks (paragraphs, lists, quotes, code, tables, media) | 4 to 8 px | 14 px | `--doc-size × 0.875` |
| Between list items | 2 px | 4 px | `× 0.25` |
| Above h1 / h2 / h3 | 16 px | 36 / 32 / 24 px | `× 2.25 / 2 / 1.5` |
| Below a heading | 4 px | 8 px | `× 0.5` |
| Around a divider | 12 px | 24 px | `× 1.5` |

### 3. Text color tokens

| Token | Before | After | Contrast after (M) |
|---|---|---|---|
| Rich text color (`editor.css:3`) | `fg-secondary` | `fg-primary` in both themes, so body, headings, bold and code share one color | light #282929 on #fcfdff: 14.3:1, Lc 100 |
| Dark `fg-primary` (`generate.ts:41`, `textMax`) | 1.0: #ffffff, 18.7:1, Lc −107 | 0.95: #eeeeee | 16.2:1, Lc −96 (Notion: Lc −96) |
| Dark `fg-secondary` (`generate.ts:38`, the second text offset) | L 0.918: #dfe4e9, 14.7:1, Lc −89 | L 0.87: #d0d5d9, which keeps the step to `fg-primary` that the UI uses today | 12.7:1, Lc −80 |
| Link | `brand-text` blue text, underline | body-colored text; 1 px underline in `brand-text` at 70%, offset 0.2 em; full `brand-text` underline on hover | the text has the body contrast; the underline marks the link (WCAG 1.4.1), so color is never alone |

The light theme changes only by the switch from `fg-secondary` to `fg-primary`. The light ladder
stays as it is. Both themes still come from one generator and one token set.

### 4. Code and quote styles

- Inline code: `--text-code`, padding 0.15 em 0.35 em, radius 4 px, `band` background, and the
  text color of its paragraph (not `fg-primary`). Light #282929 on #f1f2f4: 13.0:1, Lc 94. Dark
  #e9ebed on #1a1c1e: 14.3:1, Lc −93.
- Code block: `--text-code` (14 px), line height 1.6, the current `p-card`, `band` and
  `rounded-card`. Inline and block code now have the same size.
- Quote: the 3 px `line-secondary` border stays, padding 1 em, text in `fg-secondary`. The quote is
  then one step quieter than the body, and the border marks it. Paragraphs in a quote sit 0.5 em
  apart.

### Before and after mockups

A static mockup renders the LT read content twice, with the current and the proposed styles, with
the real Inter Variable file and the measured colors. The mockup used L 0.94 (#e9ebed) for dark
`fg-primary`; the proposal says 0.95 (#eeeeee). That is not a visible difference.

- Mockup: `/tmp/claude-1000/s/989514860447/scratchpad/read/mockup.html` (`?v=current|proposed&theme=light|dark`)
- Light at 1280: `/tmp/claude-1000/s/989514860447/scratchpad/read/compare-1280-light.png`
- Dark at 1280, with a crop of the user's Notion screenshot: `/tmp/claude-1000/s/989514860447/scratchpad/read/compare-1280-dark-notion.png`
- 375, light and dark: `/tmp/claude-1000/s/989514860447/scratchpad/read/compare-375.png`
- Dev before the change: `/tmp/claude-1000/s/989514860447/scratchpad/read/ours-page-1280-light.png`,
  `ours-page-1280-dark.png`, `ours-page-375-light.png`, `ours-page-375-dark.png`,
  `ours-issue-1280-light.png`, `ours-issue-1280-dark.png`, `ours-issue-375-light.png`, `ours-issue-375-dark.png`
- Notion public pages: `notion-1280-light.png`, `notion-1280-dark.png`, `notion-375-light.png`, `notion-375-dark.png`

All of these files are in the scratchpad directory, not in the repo. The mockups are throwaway: the
real change gets Storybook stories, per the repo rules.

## Risks

- **Density.** The scope is the rich text root and `text-body`. `text-ui`, row heights and list
  spacing do not change. `text-body` has 6 uses outside the editor: `activity.tsx:43,137`,
  `answer-card.tsx:42`, `composer.tsx:51`, `people.tsx:30` (initials in 40 px avatars) and
  `IssueActivity.tsx:93` (the "Activity" heading). Each one grows by 1 px. The build step checks
  each one in Storybook.
- **Length.** The same document is about 27% taller at 1280 (M, mockup: 1380 px to 1749 px) and
  about 19% taller at 375 (2275 px to 2697 px). Readers scroll more. That is the cost of the larger
  text, the narrower column and the space between blocks.
- **Dark theme.** `textMax` and the secondary offset change every dark screen, not only documents:
  row titles go from #ffffff to #eeeeee, and secondary text gets darker. Linear's dark text is not
  pure white either. Screenshots of the main dark screens go with the change.
- **Performance.** The change is CSS only. No new font and no new JavaScript. Blocks keep
  `content-visibility: auto` (`editor.css:173-179`). `contain-intrinsic-size: auto 1lh` now
  estimates 26 px per block. The existing `Perf` story for a 1,000-block document must stay within
  8.3 ms p95 for a keystroke.
- **Consistency.** Pages, issues, epics, the peek and comments render through the same
  `RichTextView` and `DocumentEditor`, so one rule set changes all of them. The typography guard
  test and `cn()` (`FONT_SIZE_TOKENS`) must learn the new tokens.
- **Sessions.** Defining `--container-doc` gives the session page and chat a 720 px maximum width,
  which they do not have now. Check that this is the intended width.

## Acceptance criteria

1. On a page, an issue and an epic, at 1280 and 375, in light and dark, rich text body is Inter
   Variable 16 px with a 26 px line height in `fg-primary` (computed style).
2. Headings in rendered text are 28, 22 and 18 px at weight 600; the document title is 32 px at 600.
3. The gap between two paragraphs is 14 px; above h1, h2 and h3 it is 36, 32 and 24 px; below a
   heading 8 px; between list items 4 px.
4. At 1280, the text column is at most 720 px, and full lines of the LT read sample hold at most 74
   characters.
5. Inline code and code blocks are 14 px in the doc variant and use one monospace stack.
6. A link has the body text color and an underline in `brand-text` at 70%. On hover the underline
   is full `brand-text`.
7. Dark `fg-primary` is #eeeeee (OKLCH L 0.95); body text in both themes has WCAG contrast of 7:1 or
   more and an APCA value between Lc 90 and Lc 100.
8. Comments and session entries (the compact variant) stay at 14 px / 1.5 and use the same spacing
   ratios.
9. Rows, the sidebar, menus and settings have no change in computed font size or height.
10. The `Perf` story for a 1,000-block document passes, and axe reports no violation in the
    RichTextView and DocumentEditor stories.
11. `docs/ui/design/typography-space-elevation.md` lists the tokens as built, and the typography
    guard test passes.

## Struck or rejected

- **A new font** (a serif body face or a web monospace such as JetBrains Mono): this needs the
  user's approval and adds download weight. Inter has a large x-height and reads well at 16 px. Not
  proposed.
- **18 px or larger body text** (Rello's best size): that study used a 1024×768 monitor at a long
  viewing distance. Beside 14 px app text, 18 px looks too large.
- **WCAG 1.4.12 values as defaults** (line height 1.5 times plus paragraph spacing 2 times): these
  are values that the user may set and that must not break the layout. They are not targets.
- **Notion's 700 title and 98-character lines**: the weight rules say that text never looks heavy,
  and the research favors 80 characters or fewer.
- **A larger `--font-base`**: it rescales the whole UI and makes lists less dense.
- **Blue link text in dark mode with a lighter `brand-text`**: body-colored links with an underline
  are quieter, and they avoid the low APCA value of blue on near-black.
- **An off-white or cream background in light mode**: the evidence for lower contrast (Rello &
  Baeza-Yates 2012) covers readers with dyslexia. It is a possible user setting, not a default.
- **Removing the properties column**: users need it. It is not a cause in this plan.
- **Fluid `clamp()` sizes**: app screens use the fixed rem scale.

## Sources

- Dyson, M. C. (2004). How physical text layout affects reading from screen. *Behaviour & Information
  Technology* 23(6). https://doi.org/10.1080/01449290410001715714
- Dyson, M. C. & Haselgrove, M. (2001). *IJHCS* 54(4). https://doi.org/10.1006/ijhc.2001.0458 (findings
  as reported in Dyson 2004; the paper itself was not accessible)
- Beymer, Russell & Orton (2008). An eye tracking study of how font size and type influence online
  reading. https://doi.org/10.14236/ewic/hci2008.23 (it tests size and face, not line length)
- Rello, Pielot & Marcos (2016). Make It Big! *CHI '16*. https://doi.org/10.1145/2858036.2858204
  (numbers from the authors' slides; the ACM page was blocked)
- Bernard, Chaparro, Mills & Halcomb (2003). *IJHCS* 59(6). https://doi.org/10.1016/S1071-5819(03)00121-6
- Legge & Bigelow (2011). Does print size matter for reading? *Journal of Vision* 11(5):8.
  https://doi.org/10.1167/11.5.8
- Piepenbrock, Mayr, Mund & Buchner (2013). Positive display polarity is advantageous for both
  younger and older adults. *Ergonomics* 56(7). https://doi.org/10.1080/00140139.2013.790485
- Dobres, Chahine & Reimer (2017). *Applied Ergonomics* 60. https://doi.org/10.1016/j.apergo.2016.11.001
- Sethi & Ziat (2023). Dark mode vogue. *Ergonomics* 66(12). https://pubmed.ncbi.nlm.nih.gov/36533999/
- Rello & Baeza-Yates (2012). Text customization for readability. https://www.w3.org/WAI/RD/2012/text-customization/r11
- WCAG 2.2: 1.4.6 https://www.w3.org/WAI/WCAG22/Understanding/contrast-enhanced.html, 1.4.8
  https://www.w3.org/WAI/WCAG22/Understanding/visual-presentation.html, 1.4.12
  https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html
- APCA (beta): https://github.com/Myndex/apca-w3 and https://a11yreadtech.github.io/ARC/tests/visual-readability-contrast
- Butterick, *Practical Typography*: https://practicaltypography.com/line-spacing.html,
  https://practicaltypography.com/point-size.html, https://practicaltypography.com/line-length.html,
  https://practicaltypography.com/space-between-paragraphs.html
- Bringhurst, *The Elements of Typographic Style*, via https://webtypography.net/2.1.2
- Material Design 3 type scale tokens: https://github.com/material-components/material-web/blob/main/tokens/versions/v0_192/_md-sys-typescale.scss
- Apple HIG, Typography: https://developer.apple.com/design/human-interface-guidelines/typography

Evidence on dark mode: dark text on a light background gives better legibility (Piepenbrock 2013,
Dobres 2017). Dark mode is a preference and a choice for dark rooms, so it must be as good as
possible, but it is not the reading default. No controlled study compares pure black with
off-black text on white; that claim comes from practitioners.
