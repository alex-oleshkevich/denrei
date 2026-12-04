# Design and references

New section, §4.20. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`. Phase: P1 (see `scope-and-phasing.md`).

Design planning has four parts: **references** (files and links) that agents can fetch, **mockups** (live HTML screens an agent generates, a first-class entity), a **Design view** inside a plan where mockups are made, and a **design check** in Review. The UI stays simple: dialogs, never flyouts or side panels. Figma import is not included.

## 4.20.1 Concepts

- **Reference**: a file or link with a one-line **summary** that agents receive together with it. Kinds: `image`, `pdf`, `video`, `html` (an uploaded file), `link`, `file`. Screens are not references; they are mockups (4.20.3). Fields: name, kind, mime, size, url, summary (editable), `brand` flag, `targets`, added by, added at.
- **Target**: what a reference is attached to: `project`, `plan` or `issue`. One reference can have many targets (link and unlink without copying the file).
- **Brand kit**: a project setting. The references of a project flagged `brand` (logo, fonts, a tokens file, do/don't examples) form that project's kit. Managed in project settings → Brand kit (`settings/projects/$key/brand-kit`); every project has its own kit, empty until someone adds items. The kit applies to the objects of that project only; nothing is shared across projects. Everything that used to read one shared kit (the plan Design view's brand pass, the mockup generator, the design check) reads the kit of the plan's, mockup's or issue's project.
- **Inheritance chain**: issue → plan → project → brand kit. An issue's references are its own, then those of the plan that created it (if any), its project's references, and its project's brand kit. The brand kit ends the chain and only holds items of that project. Nearest first; a reference reached through several targets appears once. Inherited items show their source ("from Plan: Courier") and are removed only where they are attached.
- **Agent context**: the exact text block an agent gets for a target. For an issue it has a **Mockups** block (4.20.3) before the references:

```
Mockups:
- MCK-3 Sessions (approved v1) — denrei://mockup/MCK-3

References:
- <name> (<kind>) — <summary> — denrei://ref/<id>
```

  The UI shows the same text verbatim in an **Agents get** disclosure, so nobody has to guess what the agent sees.

## 4.20.2 References UI

One shared **References** section, used on the issue page, project settings (plus its Brand kit page, the same section scoped to the kit), and the plan (a "References" button in the canvas toolbar opens a dialog). Inherited brand kit items show "from Brand kit" and link to the project's Brand kit page.
- Add by drop, paste or button; add a link by URL; edit the summary; link to other targets; remove with Undo.
- Limits and quota are the evidence limits (4.20.5).
- Every action is logged with actor, like other writes.

## 4.20.3 Mockups and the Design view

A **Mockup** is a first-class entity: a named live-HTML screen with versions, comments and an approved version. Plan screens are mockups created with a `planId`; a mockup can also be created without a plan.

- **Fields**: `key` (`MCK-n`, one workspace-wide counter), name, **device** (`phone`, `tablet`, `desktop`), `projectKey`, optional `planId`, **versions** (html, prompt, time, author), current version, comments, optional **approved version**, optional `variantOf`, created/updated.
- **Live HTML with tokens**: each version is one HTML document using the workspace's design tokens (CSS variables generated from the theme), so it looks like the product; the generator also follows the project's brand kit. It renders in a sandboxed iframe (`srcdoc`); **no scripts run**. Shown at device size and zoomable.
- **Mockup page** `/$workspace/mockup/$key`: header (Project › Mockups › MCK-n Name, Approved pill), the editor (screen, versions and variants, comment pins), and a **Used in** list of the issues, pages and plans that reference it.
- **Project list** `/$workspace/p/$key/mockups` (sidebar "Mockups" after Pages): key, name, device, approved check, used-in count, updated; "New mockup" asks for name, device and a prompt.
- **Plan Design view**: the third canvas tab (**Board · Design · Outline**) lists the plan's mockups and uses the same editor. The plan chat drives generation and revision. "New screen" creates a mockup with the plan's `planId`.
- **Comments**: click the screen to pin a comment (x/y in % of the screen); resolvable. "Revise" sends the chat the prompt or the selected unresolved comments.
- **Variants**: "Add variant" asks the agent for an alternative; it is a separate mockup linked by `variantOf`.
- **Versions**: every generation or revision creates a version; restoring makes it current as a new version, never rewriting history.
- **Approve** pins the shown version as the **approved version** agents build against, and, in a dialog, links the mockup to the chosen issues and plan draft issues. Each linked issue gets the acceptance criterion **"Matches mockup MCK-n"** once. **Unapprove** unpins and drops the pending criterion. Changing an approved mockup needs Unapprove first.
- **Links**: `Issue.mockupKeys`. The issue sidebar has a **Mockups** group (linked mockups, add, remove). Linking an issue to an approved mockup adds the criterion; unlinking removes it while still pending. Plan drafts carry `mockupKeys`; **Finish** (`assistant.md`) carries them onto the real issues.
- **In text**: `#MCK` and `[[` find mockups; a mention renders a chip (device icon, key, name) with a hover preview. The page and document editor has a **Mockup block** (`/mockup`): pick or describe a new mockup; it shows a live scaled preview (approved version, else current) at fixed height 320 with a caption chip, and clicking opens the mockup. Markdown: `[[mockup:MCK-1]]` alone on a line is a block. "Mentioned in" works for mockups.
- Off state: with no AI provider, mockups can be viewed and commented but not generated (see `ai-and-internal-agents.md`).

## 4.20.4 Design check in Review

In the review of claimed criteria (`todos-acceptance-requests.md`), when an issue links a mockup with an approved version, each screenshot evidence item gets **Compare with mockup** (against that approved version) with three modes:
- **Side by side**
- **Overlay** with a slider
- **Difference**: a pixel diff in the browser, with the changed percentage

It is an aid for the human verifier. It never verifies a criterion by itself; the reviewer still verifies or rejects.

## 4.20.5 Storage

- **Bytes** live in S3-compatible object storage (S3, R2 or MinIO) through the Laravel filesystem. Keys are **content hashes**, so identical files are stored once and a key never changes meaning. Reference rows never hold bytes.
- **Metadata** lives in the DB: `references` (id, workspace, name, kind, mime, size, content hash, summary, brand, added by/at) and `reference_targets` (reference, target kind, target id).
- **Mockups**: `mockups` (key, workspace, name, device, project, plan, approved version, variant of, timestamps), `mockup_versions` (mockup, version, html text, prompt, author, time), `mockup_comments`, and `issue_mockups` (issue, mockup). HTML is text in the DB, never object storage.
- **Upload**: browser gets a presigned PUT, uploads straight to storage, then confirms. Agents use the same flow as `evidence_upload_url`.
- **Download**: presigned GET, short-lived. Never a permanent public URL.
- **Limits** are the same as evidence: images ≤ 20 MB, video ≤ 200 MB, other files ≤ 5 MB unless the project raises it, plus the workspace quota. References and evidence count toward one quota.
- **Mock** (the UI prototype): files are browser object URLs held in memory and reset on reload; Mockup HTML is strings.

## 4.20.6 Agent access

- Tools `reference_list`, `reference_get` and `mockup_get`, and the resources `denrei://ref/{id}` and `denrei://mockup/{key}`; see `mcp-server.md`.
- Issue context (`issues.get`, `promptContext`, the delegation payload) includes the issue's linked mockups and its inherited references as the agent-context blocks, so a delegated agent sees them without asking.
- `mockup_get` returns the approved HTML of a mockup (the shown version when none is approved).
- Agents read references; they do not add, edit or remove them in the first version.

## 4.20.7 Skipped

- Figma import or sync.
- Real-time multi-user editing of a mockup; comment threads (a pin has one body).
- Scripts, external assets or forms inside screens.
- Automatic verification by visual diff.
- Per-reference permissions; access follows the target's.
- Reference version history (replace by adding a new file).
