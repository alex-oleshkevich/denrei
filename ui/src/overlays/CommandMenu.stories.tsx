import { useState } from "react"
import { fn } from "storybook/test"
import { commands as registry, usePageCommandContext } from "@/commands"
import { Route as HomeRoute } from "@/routes/$workspace/index"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters } from "@/test/screen-story"
import preview from "../../.storybook/preview"
import { CommandMenu, type CommandMenuItem } from "./CommandMenu"

const onSelect = fn()

const commands: CommandMenuItem[] = [
    { id: "go-settings", title: "Go to settings", section: "Navigation", hotkey: ["G", "S"] },
    { id: "toggle-theme", title: "Toggle theme", section: "General", hotkey: "Mod+Shift+L" },
    { id: "show-shortcuts", title: "Show keyboard shortcuts", section: "General", hotkey: "?" },
    { id: "open-menu", title: "Open command menu", section: "General" },
]

const issueCommands: CommandMenuItem[] = registry.filter((command) => command.scope === "issue")

function ControlledMenu({ defaultOpen, items = commands }: { defaultOpen: boolean; items?: CommandMenuItem[] }) {
    const [open, setOpen] = useState(defaultOpen)
    return (
        <>
            <button type="button" onClick={() => setOpen(true)}>
                Open menu
            </button>
            <CommandMenu
                open={open}
                onOpenChange={setOpen}
                commands={items}
                places={[]}
                resources={[]}
                searchStatus="idle"
                onQueryChange={() => {}}
                onSelect={(command) => {
                    setOpen(false)
                    onSelect(command.id)
                }}
            />
        </>
    )
}

const meta = preview.meta({
    component: CommandMenu,
    title: "Blocks/Shell/CommandMenu",
    tags: ["autodocs"],
    args: {
        open: true,
        onOpenChange: fn(),
        commands,
        places: [],
        resources: [],
        searchStatus: "idle",
        onQueryChange: fn(),
        onSelect,
    },
    render: () => <ControlledMenu defaultOpen />,
})

export const Open = meta.story()

export const RunWithEnter = meta.story({
    beforeEach: () => onSelect.mockClear(),
})

export const Filtered = meta.story({})

export const NoResults = meta.story({})

export const EscapeCloses = meta.story({})

export const IssueCommands = meta.story({
    render: () => <ControlledMenu defaultOpen items={issueCommands} />,
})

function PublishedIssue() {
    usePageCommandContext({
        issue: {
            key: "MOB-1",
            title: "Login button does nothing on Safari",
            isDeleted: false,
            previousKey: "MOB-0",
            nextKey: "MOB-2",
            remove: fn(),
            restore: fn(),
            addSubIssue: fn(),
            openPicker: fn(),
        },
    })
    return null
}

const IssuePage = () => (
    <>
        <PublishedIssue />
        <AppAt to={HomeRoute.to} params={{ workspace: "acme" }} user={sampleUser} />
    </>
)

export const SubjectGroupFirst = meta.story({
    parameters: screenParameters,
    render: IssuePage,
})

export const HotkeyRunsRightAfterEscape = meta.story({
    parameters: screenParameters,
    render: IssuePage,
})

export const PaletteStaysClosedOverAnotherDialog = meta.story({
    parameters: screenParameters,
    render: IssuePage,
})

export const LongListFadesUntilScrolledToEnd = meta.story({
    parameters: screenParameters,
    render: IssuePage,
})

export const SubjectChip = meta.story({
    parameters: screenParameters,
    render: IssuePage,
})

export const NoChipWithoutSubject = meta.story({
    parameters: screenParameters,
    render: () => <AppAt to={HomeRoute.to} params={{ workspace: "acme" }} user={sampleUser} />,
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    parameters: screenParameters,
    render: IssuePage,
})

export const PerfType = meta.story({
    tags: ["perf", "!dev"],
    parameters: screenParameters,
    render: IssuePage,
})
