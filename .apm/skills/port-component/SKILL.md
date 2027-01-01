---
name: port-component
description: How to bring one UI component into Denrei, ported from the prototype (`../tasktracker/ui`) or written new. Find what already exists, plan the composition, interface and files, write it with container queries, then check it live in light, dark, desktop and mobile. Use before porting any prototype component and before adding any component to `ui/src`.
---

# Port a component

One component at a time, in four steps. Each step ends on its criterion; the next one starts only
then. Order, layers and what to fix when porting are in the Denrei page
Porting from the prototype (`page_search {home: "DEN"}`);
this skill is the loop for a single component.

## 1. Find what exists

Before the plan, look for the component itself, a near twin, and a neighbor that could take the
new need:

- `just storybook-cli tools docs list`, then `docs show --id <id>` for every candidate (the
  `component-docs` skill).
- The code graph and `rg` over `packages/kit/src/components`, `ui/src/containers`, `ui/src/features`, for
  the same markup, the same props, the same name under another word.
- For anything a person sees on a phone, the phone pieces of the Denrei page Phone screens §3 (`TwoLineRow`,
  `BottomSheet`, `PropStrip`, `SplitView`, `DialogShell`, `ShellHeader`) are the candidates first.

Each candidate ends in one verdict:

| Verdict | When |
|---|---|
| **Reuse** | it already does the job; use it as is |
| **Extend** | the need is one more variant, size or slot of the same thing |
| **Recompose** | two components share a part: pull the part out, both compose it |
| **New** | nothing covers the job; the new component names a thing a designer would name |

Split along meaning, never along markup: a part earns its own component when it has a name of
its own and a second caller now (a `StatusIcon`, a `PropertyRow`), not when a `div` repeats.
A prop that flips the structure is the sign of two components; a prop that tunes one is a
variant.

**Done when** every candidate has a verdict and the reason fits on one line.

## 2. Plan

Write the plan into the issue description (`issue_update`) before any code:

- **Composition**: the tree, from the primitives (`components/ui`) up, naming what is reused,
  extended, recomposed or new.
- **Interface**: the props type of each new or changed component. Data comes in through props;
  children and named slots over configuration flags; events as `onX` callbacks; no prop the
  first caller does not pass.
- **Files**: one path per component, in the layer that page assigns (`components/ui`,
  `components/app`, `containers`, `features/<name>`). Only kit components get `.stories.tsx` files.
- List every action the screen offers and name the registry command for each (new or existing).
  A planned action with no command is not planned.
- Second-level settings (opened from a settings page, such as a project's Labels) open in a
  dialog, never on a subpage: a child route of that page that renders `SettingsDialog`.

**Done when** the plan names every file the change creates or edits, and every prop has a caller.

## 3. Write

Port, never paste (that page, Fix on the way in), with the tokens and rules of the UI design pages.

**Responsive through container queries.** A component answers to the width of the space it is
given, not to the screen: `@container` on the region that owns the width (a panel, a card, a
dialog body), `@md:`/`@max-md:` variants inside it, named containers (`@container/panel`) when
nesting makes the nearest one ambiguous. The same component in a narrow sidebar and a wide page then
needs no prop. Phone structure (page shell, header, bottom bar, sheets instead of popovers, 44 px
targets) follows the viewport instead: `max-md:` or `useIsMobile`, as the page Phone screens rule 1 says.

**Done when** `just ui-typecheck` and `just ui-lint` pass, and a diff against the prototype file
shows no variant, prop, export, token, helper or branch that nothing in Denrei calls yet.

## 4. Live check

For `ui/`, check the running app at 375 and 1280 px in both themes and stop here.
The Storybook instructions below apply only to `packages/kit`.

Follow `write-stories` for the stories: one per state a person can meet (empty, loading, error,
long content, every variant), with no `play` function (stories are visual only).

Then check **in-house** components **live**; a component installed from a registry is never
live-checked on its own, only through the in-house component or screen that uses it. Run
`just storybook`, then with the `brr` CLI open each story's iframe in both themes at both widths,
take a screenshot of each of the four, and look at it. The mobile width is 375 px; check 320 px too, and
tap through every sheet, menu and dialog the component opens, with a screenshot of each:

```bash
brr profile create denrei-check --template chromium-headless        # once
brr profile launch denrei-check --url "http://localhost:6006/iframe.html?id=<story-id>&globals=theme:light" --json
brr tab emulate --tab-id <tab-id> --viewport '{"width":1280,"height":800}'    # mobile: {"width":375,"height":812}
brr tab screenshot --tab-id <tab-id> -o <scratchpad>/<story-id>-light-1280.png
brr tab navigate --tab-id <tab-id> "http://localhost:6006/iframe.html?id=<story-id>&globals=theme:dark"
brr instance stop <instance-id>                                    # when done
```

The bare iframe ignores Storybook's viewport toolbar, so the emulated viewport is the width.

Judge each screenshot against the prototype's story at the same settings, the UI design pages and
the checklist of the page Phone screens: contrast and tokens in both themes, nothing clipped or
overflowing at 375 and 320 px, 44 px tap targets, the layout switching where the container query
says. The `theme` global and the `@container/panel`
wrapper come from `.storybook/preview.tsx`; if either is missing, add it there once, never per
story.

**Done when** `just storybook-build` passes and all four screenshots per story
have been looked at, with what each showed in the reply.
