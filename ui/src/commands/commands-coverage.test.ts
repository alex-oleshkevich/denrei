import { expect, test } from "vitest"
import { commands } from "./registry"

const featureFiles = import.meta.glob<string>(
    ["../features/**/*.tsx", "../layouts/**/*.tsx", "!../**/*.stories.tsx", "!../**/*.test.tsx"],
    { query: "?raw", import: "default", eager: true },
)
const featureSources = import.meta.glob<string>(
    ["../features/**/*.{ts,tsx}", "../layouts/**/*.{ts,tsx}", "!../**/*.stories.tsx", "!../**/*.test.{ts,tsx}"],
    { query: "?raw", import: "default", eager: true },
)
const sourceFiles = import.meta.glob<string>(
    [
        "../**/*.ts",
        "../**/*.tsx",
        "!../commands/**",
        "!../**/*.d.ts",
        "!../**/*.test.ts",
        "!../**/*.stories.tsx",
        "!../**/*.test.tsx",
    ],
    { query: "?raw", import: "default", eager: true },
)
const publisherFiles = import.meta.glob<string>(
    ["../features/**/*.tsx", "../layouts/**/*.tsx", "../routes/**/*.tsx", "!../**/*.stories.tsx", "!../**/*.test.tsx"],
    { query: "?raw", import: "default", eager: true },
)

const MENU_ONLY = [
    "../features/settings/members/MembersSection.tsx",
    "../features/settings/memories/MemoryRow.tsx",
    "../features/settings/agents/AgentsSection.tsx",
    "../features/settings/runners/runner-rows.tsx",
    "../features/settings/labels/LabelsSection.tsx",
    "../features/settings/connections/ConnectionsSection.tsx",

    "../features/issues/IssuePicker.tsx",
    "../features/issues/IssueRelationsPicker.tsx",
    "../features/pages/PagePicker.tsx",
    "../features/pages/GoToPageDialog.tsx",

    "../features/issues/IssueSubIssues.tsx",
    "../features/epics/EpicPage.tsx",
    "../features/pages/PageRow.tsx",
    "../features/pages/PageMenu.tsx",
]
const KEYDOWN_ALLOWED = ["../features/pages/title-draft.ts"]

const withPattern = (files: Record<string, string>, pattern: RegExp, allowed: readonly string[]) =>
    Object.entries(files)
        .filter(([path, source]) => pattern.test(source) && !allowed.includes(path))
        .map(([path]) => path)

// GIVEN a feature or layout file
// WHEN it writes a menu item with its own onSelect
// THEN the file must be in the allowlist, because menu items come from the registry
test("menus do not write inline onSelect items", () => {
    expect(withPattern(featureFiles, /\bonSelect: /, MENU_ONLY), "build the menu with commandActions").toEqual([])
})

// GIVEN a source file outside ui/src/commands
// WHEN it calls useHotkeys
// THEN the file must be in the allowlist, because hotkeys come from the registry
test("hotkeys are bound only by the registry", () => {
    expect(withPattern(sourceFiles, /\buseHotkeys?\(/, []), "add a hotkey to a command").toEqual([])
})

// GIVEN a feature or layout file
// WHEN it listens for keydown on the document or window
// THEN the file must be in the allowlist, because hotkeys come from the registry
test("features do not listen for keydown", () => {
    expect(withPattern(featureSources, /addEventListener\("keydown"/, KEYDOWN_ALLOWED), "use a command").toEqual([])
})

// GIVEN the registry
// WHEN its commands are listed
// THEN ids are unique, no hotkey is bound twice in a scope, and every non-global scope has a publisher
test("the registry is consistent", () => {
    const ids = commands.map((command) => command.id)
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([])

    const hotkeys = commands.flatMap((command) => (command.hotkey ? [`${command.scope}:${command.hotkey}`] : []))
    expect(hotkeys.filter((hotkey, index) => hotkeys.indexOf(hotkey) !== index)).toEqual([])

    const sources = Object.values(publisherFiles)
    const scopes = new Set(commands.map((command) => command.scope).filter((scope) => scope !== "global"))
    const unpublished = [...scopes].filter(
        (scope) =>
            !sources.some((source) =>
                new RegExp(`usePageCommandContext\\(\\{[\\s\\S]{0,300}?\\b${scope}\\b(?=\\s*[:,}])`).test(source),
            ),
    )
    expect(unpublished).toEqual([])
})

// GIVEN a command whose title ends in an ellipsis
// WHEN it runs
// THEN it opens a picker or an overlay to collect the value
test("a title ending in an ellipsis asks for more input", () => {
    const withoutInput = commands
        .filter((command) => command.title.endsWith("…") && !/openPicker|openOverlay/.test(String(command.run)))
        .map((command) => command.id)
    expect(withoutInput).toEqual([])
})
