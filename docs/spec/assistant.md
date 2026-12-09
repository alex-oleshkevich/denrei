# Assistant

Original spec sections: §4.17 (new). Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

### 4.17 Assistant — P1
A Linear-"Agent"-style workspace chat. **The assistant proposes, humans apply.**

**Entry points**
- Sidebar **Assistant** page (full-page chat with history).
- Bottom-right **launcher** opening a floating panel on any page.
- `⌘J` toggles the panel (and focuses the input).
- **Context chips** above the input: the current issue / epic / release / page / loop is added automatically; `+` adds more (search issues, epics, releases, pages, loops). Chips are sent as context and can be removed.

**Proposal cards** — typed blocks in a response; each applies real mutations through the normal internal APIs.
| Card | Content | Apply |
|---|---|---|
| Issue breakdown | spec page or epic → issues with title, description, acceptance criteria and `blockedBy` links; rows editable/removable before applying | creates the issues (+ criteria, relations) in the epic |
| Plan proposal | issue moves between releases, with readiness gaps (Definition of Ready) and dependency warnings per move | applies the planner moves |
| Assignment / delegation | suggested assignee and/or delegate agent per issue, with the reason | sets assignee/delegate (opens agent sessions) |
| Loop draft | a loop (§4.18) prefilled from the conversation | opens it in Loops for review; saved disabled until the user enables it |
| Issue list answer | issues matching a question, as a live list | none (read-only; can bulk-select into other actions) |

- **Never mutates without an explicit Apply** (per card, or "Apply selected" inside a card). Every applied card shows **Undo** (reverts the mutations it made, as one batch) for a limited window.
- Every applied change is written to the event log as `actor = user`, `via = assistant` (plus the card id), so activity shows "Alice (via Assistant)". The assistant itself has no write identity.
- Not-ready issues in a plan card carry the same "Allow anyway" override as the planner; the override is logged.

**Planning mode**
For when you just want to discuss, visualize and get the big picture of a feature. When the plan is done, epics and issues are created.
- A **plan** is a saved, shareable draft for **one feature**, with a chat and a canvas. Plans are listed on the Assistant page and can be shared by link with project members.
- The canvas has five tabs (`?view=board|design|outline|memories|notes`; a select on phones):
  - **Board**: freeform stickies and clusters, plus diagrams the assistant draws (user flow, sequence, boxes-and-arrows).
  - **Design**: the plan's mockups (see `design-and-references.md`).
  - **Outline**: a draft epic with draft issues and their acceptance criteria, editable inline.
  - **Memories**: one-sentence memories grouped by kind (decision, constraint, user, metric, risk, question), pinned first, each with a source chip.
    - Project memories share these kinds.
    - After every plan-chat reply the assistant adds 1-3 memories it found in the user's message and in research. They go in directly; the reply's "Added to the plan" card lists "N memories" and Undo removes them.
    - Source: a chat message (the chip jumps to it in the chat and highlights it), research (title and URL, opens the link) or you (the label only).
    - Search, a kind filter, and "Add memory" (one line plus a kind). Row menu: Edit (inline), Change kind, Pin/Unpin, Delete (toast with Undo).
    - The assistant knows the memories and can cite them ("What do we know so far?"). They are part of the plan's context.
  - **Scratchpad**: one document editor per plan for free text and images (paste or drop), saved as you type. Only you and the assistant see it; the assistant reads it as context. Finish does not copy it.
- The assistant adds to the Board, the Outline or the Memories as the chat goes. Each addition shows **Undo**; nothing is created in the project yet.
- **Finish**: "Create epic and N issues" (optional project and release) creates the real epic and issues (the epic description gets a **Key memories** section grouped by kind; with more than 12 memories only pinned memories, decisions and constraints go in), marks the plan **Done** and links to what was created. It has **Undo** and is logged like any other applied card (`via = assistant`).
- Out of scope: re-planning existing releases (that stays on the releases and readiness pages), timelines, scoring matrices, what-if scenarios.

**Runtime**
- A **built-in app** (first-party, uses only the public platform; scopes are the requesting user's, never wider).
- Uses the workspace's configured **model provider** (BYOK: provider, model, API key in workspace settings → Assistant). No provider configured → the launcher explains how to set one up (admins) and the feature stays off.
- Intent/tool layer: the model calls internal read APIs (search, issue/epic/release/page get, readiness) and emits proposal cards as structured output; it has no direct mutation tools.
- Same internal APIs as the UI. **The MCP surface does not change.**

**Data**
- Chats (`assistant_chats`, `assistant_messages`) are **per user and private**: not visible to admins or other members, deleted with the user or on "Delete chat". Proposal cards store their payload and applied/undone state.
- Model calls send only the context the user attached or the assistant fetched under that user's permissions.


**Internal agent**
- The composer header picks an internal agent with the Chat skill (default Denrei). A chip shows the effective model (the agent's model, or the workspace chat default). Only admins can change the agent.
- Each answer records usage (agent, model, tokens) and shows the agent and model.
- With no usable provider, or when the monthly budget pauses chat, the composer shows the shared AI off state.
- Plan chat runs as the internal agent with Planning and names that agent in the header. The same off state applies.
- ⌘K **Summarize issue** (issue scope) opens the assistant with a finished summary and its sources.
- Epic activity has **Draft update**, which inserts a status-update draft into the update editor. Posting it is a real epic comment.
- DocumentEditor `/ai` offers Improve writing, Draft acceptance criteria and Make shorter. The result is an inline suggestion with Accept and Discard.
**Entry from other surfaces**: "Break down into issues" on pages and epics, and "Propose re-plan" on release readiness and the release menu, open the assistant with the matching context chip and card (see `releases.md`, `issues-and-epics.md`).
