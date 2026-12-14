# How a team wiki is organized and how its pages read

Researched 2026-12-11 for the Denrei agent skill, to replace "nest by the reader's question" with
named root folders and to make page templates read like a person wrote them. Text marked
**Opinion** is a judgment, not a sourced fact.

Gap: the GitLab handbook (handbook.gitlab.com) now redirects to a sign-in page, so its section tree
was not read. Only its public editing page [3] was. Notion's engineering-wiki template page lists no
sections, so only Notion's help guide [9] was used.

## 1. TL;DR

- Mature doc sets split the top level by kind of page: Kubernetes has Concepts, Tasks, Tutorials and
  Reference [10]. Records get their own home: adr-tools keeps ADRs in `doc/adr` [1], MADR in
  `docs/decisions` [2], the Backstage ADR plugin points at `docs/adrs` [11].
- Confluence creates an index page the first time a space gets a retrospective, meeting notes page
  or troubleshooting article [5][6][7]. So a folder appears with its first page, never before.
  Diataxis says the same about empty structure: "Don't do that. It's horrible." [12]
- A landing page "should read like an overview", not a bare list of links [13]. Lists longer than
  about seven items are hard to read unless they have a mechanical order (numbers, dates, A to Z)
  [13].
- Do not repeat text from a parent title in a child title [4]. Inside a Runbooks folder, "Runbook:"
  in the title is noise.
- adr-tools puts the number in the title ("# 1. Record architecture decisions") [1]. MADR drops it
  from the heading only because the file name carries it [2]. A Denrei page has no file name, so the
  number stays in the title.
- One H1 per page, never skip a level, no empty heading [8][14]. In Denrei the title field is the
  H1, so a body starts at H2.
- Atlassian writes the postmortem summary as sentences that include the severity and duration, not
  as a field block [15]. Follow-up actions become tracked work items with an owner and a deadline
  [15].

## 2. Findings

### 2.1 Top-level folders

| Folder | Seen in | Note |
|---|---|---|
| Tutorials, how-tos (Tasks), Reference, Concepts | Kubernetes docs [10], Diataxis [13] | Diataxis also allows grouping by audience first when readers differ a lot [13] |
| ADRs or Decisions | adr-tools [1], MADR [2], Backstage [11], Confluence decision log [16] | Numbered in order |
| Runbooks or playbooks | Google SRE: "Each alert should have a corresponding playbook entry" [17] | One page per alert |
| Postmortems | Google SRE [18], Atlassian [15] | Kept together so patterns across incidents show [15] |
| Meeting notes | Confluence blueprint, with an index page [6] | Newest first |
| Retrospectives | Confluence blueprint, with an index page [5] | Dated |
| Troubleshooting | Confluence blueprint, with an index page [7] | Folded into how-tos here (**Opinion**) |
| Onboarding, Teams | Notion engineering wiki guide: onboarding resources, a "Teams" page with one subpage per team [9] | Workspace level |
| Glossary | Earlier slice, `page-types.md` | One page per home |
| Branding | The user's list | Logo, colors, type, voice |
| Plans, Specs, RFCs, Research | Earlier slice, `page-types.md` | Records that stay open until done |

Notion allows unlimited nesting [9]; Confluence warns that very wide page trees get slow [19].
Neither gives a depth limit. The three-level limit stays an **Opinion** from the earlier slice.

### 2.2 Titles inside a folder

- GitLab docs: "Do not repeat text from earlier topic titles", keep titles under 70 characters, and
  avoid "Overview" and "Introduction" as titles [4].
- Google: sentence case for every heading and title [8].
- adr-tools title: `# NUMBER. TITLE`; its own first record is "1. Record architecture decisions"
  [1]. Its ADR 8 adopts ISO 8601 dates [1].
- MADR ADR-0002, "Do Not Use Numbers in Headings": the number lives in the file name `NNNN-title.md`
  and the heading is the title only, so ADRs can be renamed and copied between repositories [2].
- Google SRE example postmortem title: "Shakespeare Sonnet++ Postmortem (incident #465)" [18]. It
  carries the type word because it lives in a book, not in a postmortems folder.

### 2.3 Headings

- "Don't skip levels of the heading hierarchy." "Only use a level-1 heading once on a page." "Don't
  use empty headings." [8]
- GitLab: no H1 in the body because the title is the H1; "For each subsection, increment the
  heading level"; "Do not skip a level"; avoid levels deeper than H5 and move such content to a new
  page [14].

### 2.4 Prose over fields

- Atlassian's postmortem summary is a paragraph: "Between the hour of ... on {DATE}, {NUMBER} users
  encountered ... This {SEVERITY LEVEL} incident affected {X%} of users." [15]
- The humanizer skill (Wikipedia, "Signs of AI writing") flags lists whose items start with a bold
  label and a colon, headings followed by a line that restates them, and title case in headings
  [20].

## 3. Denrei facts that constrain the rules

Checked against the tree on 2026-12-11.

- No depth limit. `page_create {parent}` and `page_move {parent}` accept any depth; the only check
  is that a page cannot move under itself (`src/actions/pages.rs`, `resolve_parent`).
- A subpage stays in its parent's home: "A subpage stays in its parent's home."
  (`ensure_same_home`). A folder in a project home holds only that project's pages.
- A page with an empty body persists over MCP. `page_create` passes `discardable: false`
  (`src/http/mcp/pages.rs`); only blank "Untitled" pages made in the app expire after an hour.
- The app lists a page's subpages under its body (`ui/src/features/pages/Subpages.tsx`), and
  `page_get` returns them in order, up to 1,000. A folder page needs no hand-made link list.
- A new page goes last under its parent (`end_of_siblings`), so records sort oldest first unless
  someone moves them.
- `[[page:Title]]` resolves by exact title, ignoring case, across every page the API key can see,
  in all homes (`pages_by_title` in `src/actions/links.rs`). Two matches fail the whole write with
  "No single page is titled '...'". Every project home that has a "Runbooks" folder or a "Glossary"
  page makes that title ambiguous.
- `page_search` uses the `simple` text config with prefix matching (`search_tsquery`): "Runbook"
  finds "Runbooks". Each hit carries `parent_id` and `home`, so a root folder is the hit with
  `parent_id: null` and the exact title.

## 4. Use in the Denrei skill

- Name the root folders per home, create each with its first page, and put every typed page under
  its folder.
- Titles carry no type word. ADRs and RFCs: "12. Post refunds in the order currency", adr-tools
  style, because the title is the page's only name. Postmortems, meeting notes and retrospectives:
  ISO date first.
- Find the next ADR number from the folder's subpages (`page_get`), not from a title search.
- Link folders, Glossary and Changelog pages by page id.
- A folder page gets one or two sentences of overview, no link list.
- Inside a folder, group by area once one area passes about seven pages. Numbered and dated records
  need no grouping.
- Templates: lead paragraph, H2 and H3 only, sentences for owners, dates and severity. Lists only
  for steps and real sets.
- Plan template: the planning skill's sections in its order, without files, signatures, test
  commands and worker briefs.

## 5. Sources

1. adr-tools, README, `src/template.md` and `doc/adr/`. https://github.com/npryce/adr-tools
2. MADR, home page and ADR-0002 "Do Not Use Numbers in Headings". https://adr.github.io/madr/ and https://github.com/adr/madr/blob/main/docs/decisions/0002-do-not-use-numbers-in-headings.md
3. GitLab handbook, editing the handbook. https://gitlab.com/gitlab-com/content-sites/handbook/-/blob/main/content/handbook/about/editing-handbook/_index.md
4. GitLab docs, topic types. https://docs.gitlab.com/development/documentation/topic_types/
5. Confluence, Retrospective blueprint. https://confluence.atlassian.com/doc/retrospective-blueprint-427623496.html
6. Confluence, Meeting Notes blueprint. https://confluence.atlassian.com/conf102/meeting-notes-blueprint-1875248090.html
7. Confluence, Troubleshooting Article blueprint. https://confluence.atlassian.com/conf100/troubleshooting-article-blueprint-1627456870.html
8. Google developer documentation style guide, Headings. https://developers.google.com/style/headings
9. Notion, "How to build a wiki for your engineering team". https://www.notion.com/help/guides/how-to-build-a-wiki-for-your-engineering-team
10. Kubernetes documentation, top-level navigation. https://kubernetes.io/docs/home/
11. Backstage community ADR plugin. https://npmjs.com/package/@backstage-community/plugin-adr
12. Diataxis, "How to use Diataxis". https://diataxis.fr/how-to-use-diataxis/
13. Diataxis, "Diataxis in complex hierarchies" (removed from the live site; read from the Internet Archive). https://web.archive.org/web/2024/https://diataxis.fr/complex-hierarchies/
14. GitLab docs style guide, Markdown. https://docs.gitlab.com/development/documentation/styleguide/markdown/
15. Atlassian, "A guide to the incident postmortem process" and template. https://www.atlassian.com/incident-management/postmortem/templates
16. Atlassian partner blog on Confluence templates (decision log). https://uwaterloo.ca/atlassian/blog/confluence-templates-standardize-how-your-team-works
17. Google SRE workbook, "Being On-Call". https://sre.google/workbook/on-call/
18. Google SRE book, "Example Postmortem". https://sre.google/sre-book/example-postmortem/
19. Atlassian support, "Confluence pages with too many direct pages". https://support.atlassian.com/portfolio-insights/docs/confluence-pages-with-too-many-direct-pages/
20. Wikipedia, "Signs of AI writing", as carried by the humanizer skill. https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing
