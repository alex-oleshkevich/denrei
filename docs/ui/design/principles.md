# Principles and evidence levels

Original design sections: preamble, §1. Section numbers (§) keep the original numbering; see the map in `SKILL.md`.

How the UI looks, behaves, and gets built. Based on how Linear designs and builds its interface, adapted to our stack (React + shadcn/ui + Tailwind v4).

**Evidence levels used below**
- **[L]** stated by Linear (blog, docs, Method).
- **[site]** measured from linear.app marketing-site CSS (2026-11-12). The product app's tokens are not public; site values are the closest verified proxy.
- **[ours]** our decision, not taken from Linear.

Sources: *A design reset* (2024-03), *How we redesigned the Linear UI* (2024-03), *A calmer interface for a product in motion* (2026-03), *Styling Linear for the future with StyleX* (2026-08), *Quality Wednesdays* (2025-08), *Invisible details* (2020-09), *Settings are not a design failure* (2022-02), *A Linear spin on Liquid Glass* (2025-10), *The Linear Method*, docs (Display options, Inbox, Agent Interaction Guidelines).

---

## 1. Principles

### 1.1 Product principles (Linear Method) [L]
- **Build for the creators.** The people doing the work come first; reports come second.
- **Purpose-built, opinionated.** Endless flexibility makes each team invent its own workflow, and that turns into chaos as teams grow. Ship strong defaults.
- **Aim for clarity.** Don't invent terms. A project is called a project.
- **Say no to busy work.** The tool works for the user. Automate "work around work".
- **Simple first, then powerful.** Easy to start; depth shows up as the team grows.
- **Decide and move on.**

### 1.2 Interface principles
1. **Don't compete for attention you haven't earned.** [L] Not every element gets the same visual weight. Task content stays in focus; orientation and navigation recede. Linear's sidebar is "a few notches dimmer" than content; tabs are compact; icons are fewer and smaller, with no colored backgrounds.
2. **Structure should be felt, not seen.** [L] Borders and separators multiply quietly. Use as few as possible, keep them soft and low-contrast, and prefer alignment and tonal steps.
3. **Dense but calm.** [L] Keep a lot of information on screen without it feeling overwhelming. Small type, tight rows, little chrome, one accent.
4. **Speed is a design feature.** [L] No spinners on navigation, no layout shift, and every frequent action reachable from the keyboard. Seconds per interaction add up across hundreds of interactions a day.
5. **Predictable placement.** [L] The 2026 refresh fixed header actions (share, copy link, open PR) that had drifted into inconsistent spots. The same action lives in the same place on every view.
6. **Timeless and neutral.** [L] Hold back on the brand color in chrome; use warm, low-saturation grays. Nothing trendy that will date the product.
7. **Invisible details.** [L] Users won't see a submenu safe-triangle or a 150 ms fade-out, but they feel it. Getting these right is the job.
8. **Agents are visible teammates, humans are accountable.** [L, AIG] Agents are always marked as agents, give instant feedback, show their state, and stop when asked.

### 1.3 Process principles
- **Quality is a habit, not a phase.** [L] At Linear's *Quality Wednesdays*, each engineer brings one small polish fix (≤1 h) to the team meeting every week; they've shipped 1,000+ so far, all tracked with a `quality` label. Spotting flaws works best as a group, because people miss the flaws in UI they built themselves. **[ours]** We do the same: a `quality` label, and one fix per person per week.
- **Pay design debt in sweeps.** [L] Incremental features unbalance the whole; do a holistic reset every 2–3 years. Between resets, prune edges continuously.
- **Concept first.** [L] Explore direction as a "concept car" across many screens, stress-test it against every view type (list, board, split, full, inbox, triage), then ship behind a feature flag and dogfood it.
- **Settings vs preferences.** [L] Product *settings* must be right by default. Personal *preferences* (theme, cursor style, density) are taste and fine to expose. The settings page doubles as onboarding.
