# Porting from the prototype

The prototype at `../tasktracker/ui` is the reference for look and behavior: about 780 files,
React 19 + Base UI + TanStack, with a mock store as its data layer. **Port, never paste**: each
component arrives in Denrei reworked to the rules below, smallest pieces first. Each single
component goes through the `port-component` skill: find, plan, write, story and live check.

## Order

1. Theme: `theme/generate.ts`, `theme-provider.tsx`, `theme-scope.tsx`, the `@theme` mapping in
   `index.css`, and their tests. Everything else depends on the tokens.
2. Guard tests: `theme/tokens.test.ts`, `theme/typography.test.ts`,
   `feature-boundaries.test.ts`, `stories-coverage.test.ts`. They enforce the rules from day one.
3. Primitives (`components/ui`), then the missing ones the prototype hand-rolled in the app layer:
   select, checkbox, tabs, avatar, badge, separator, scroll-area, skeleton.
4. Pure app components (`components/app`): chrome, list, board, properties, pickers, responsive.
5. Shell: layouts, overlays (`overlay-store`, `OverlayHost`), commands (registry, hotkeys, ⌘K,
   shortcut sheet).
6. Containers and features, one product surface at a time, each wired to real API data.

## Layers

| Layer | May import | Never imports |
|---|---|---|
| `components/ui` | tokens, `lib/` | anything above it |
| `components/app` | `components/ui`, `lib/` | data (`collections/`, API), features, containers |
| `containers` | the two above, `collections/`, `commands/` | features, overlays |
| `features/<name>` | everything below, other features only through `@/features/<name>` | another feature's internals |
| `routes` | features through their `index.ts` | feature internals |

Extend `feature-boundaries.test.ts` so every row is enforced, not only the feature rule.

## Fix on the way in

- **The mock is not a data layer.** A component that read `@/mock` gets its data through props
  (app layer) or a container hook over TanStack DB collections.
- **Business logic moves to Rust**: workflow engine, assistant engine, planning, version
  suggestion, release rules. The prototype's code and tests become the spec and the Rust tests.
- **One component per widget.** `chrome.tsx` buttons fold into `ui/button` variants;
  `auth-fields` inputs into `ui/input`; one `PickerList`.
- **One type per concept**, generated from the API (`Hue`, `RefTarget`, `Invite`, `TriageRule`
  each once). Projects are referenced by `project_key` everywhere.
- **No hardcoded workspace or project** (`"acme"`, `"MOB"`): they come from the route.
- **Files over ~300 lines split by responsibility** (`plan/views/board/controller.ts`,
  `commands/registry.ts`, `workflows/fields.tsx`): the registry is built per feature and merged.
- **Every feature has an `index.ts`**; routes import only that.
- **Helpers live in `lib/`** (`timeAgo`, `formatBytes`), never in mock or a feature.
- **No `as unknown as`, `@ts-expect-error` or `biome-ignore`** without a one-line reason.
- Dependencies come over only when used: TanStack Form, Pacer and DB get real call sites or stay
  out; one graph layout library (`elkjs` or `dagre`); Tiptap v3, not v2.
