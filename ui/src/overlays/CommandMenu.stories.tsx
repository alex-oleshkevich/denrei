import {
    closeWithEscape,
    DIALOG_BUDGET_MS,
    INTERACTION_BUDGET_MS,
    p95ToFrameReady,
    typeInto,
} from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import { commands as registry, usePageCommandContext } from "@/commands"
import { Route as HomeRoute } from "@/routes/$workspace/index"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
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
    play: async ({ userEvent }) => {
        const input = await screen.findByRole("combobox")
        await userEvent.type(input, "theme{Enter}")
        await expect(onSelect).toHaveBeenCalledWith("toggle-theme")
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    },
    beforeEach: () => onSelect.mockClear(),
})

export const Filtered = meta.story({
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByRole("combobox"), "go to")
        await waitFor(() => expect(screen.getByRole("option", { name: /Go to settings/ })).toBeVisible())
        await expect(screen.queryByRole("option", { name: /Toggle theme/ })).toBeNull()
    },
})

export const NoResults = meta.story({
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByRole("combobox"), "zzz")
        const empty = await screen.findByText("No results")
        await waitFor(() => expect(empty).toBeVisible())
    },
})

export const EscapeCloses = meta.story({
    play: async ({ userEvent }) => {
        await screen.findByRole("dialog")
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    },
})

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

const openPalette = (userEvent: { keyboard: (keys: string) => Promise<void> }) =>
    userEvent.keyboard("{Control>}k{/Control}")

export const SubjectGroupFirst = meta.story({
    parameters: screenParameters,
    render: IssuePage,
    play: async (context) => {
        await settled(context)
        await openPalette(context.userEvent)
        await screen.findByRole("combobox")
        const headings = [...document.querySelectorAll("[cmdk-group-heading]")].map((heading) => heading.textContent)
        await expect(headings[0]).toBe("Issue")
        await expect(screen.queryByRole("option", { name: /Open command menu/ })).toBeNull()
    },
})

export const HotkeyRunsRightAfterEscape = meta.story({
    parameters: screenParameters,
    render: IssuePage,
    play: async (context) => {
        await settled(context)
        await openPalette(context.userEvent)
        await context.userEvent.type(await screen.findByRole("combobox"), "theme")
        await context.userEvent.keyboard("{Escape}?")
        const sheetTitle = await screen.findByRole("heading", { name: "Keyboard shortcuts" })
        await waitFor(() => expect(sheetTitle).toBeVisible())
        await context.userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("heading", { name: "Keyboard shortcuts" })).toBeNull())
        await openPalette(context.userEvent)
        await expect(await screen.findByRole("combobox")).toHaveValue("")
        await waitFor(() => expect(screen.getAllByRole("option")[0]).toHaveTextContent("Change status"))
    },
})

export const PaletteStaysClosedOverAnotherDialog = meta.story({
    parameters: screenParameters,
    render: IssuePage,
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("?")
        await screen.findByRole("heading", { name: "Keyboard shortcuts" })
        await openPalette(context.userEvent)
        await expect(screen.queryByRole("combobox")).toBeNull()
        await waitFor(() => expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible())
    },
})

export const LongListFadesUntilScrolledToEnd = meta.story({
    parameters: screenParameters,
    render: IssuePage,
    play: async (context) => {
        await settled(context)
        await openPalette(context.userEvent)
        const list = await screen.findByRole("listbox")
        await waitFor(() => expect(list.scrollHeight).toBeGreaterThan(list.clientHeight))
        await expect(getComputedStyle(list).maskImage).not.toBe("none")
        list.scrollTop = list.scrollHeight
        await waitFor(() => expect(getComputedStyle(list).maskImage).toBe("none"))
    },
})

export const SubjectChip = meta.story({
    parameters: screenParameters,
    render: IssuePage,
    play: async (context) => {
        await settled(context)
        await openPalette(context.userEvent)
        await expect(await screen.findByText("MOB-1 Login button does nothing on Safari")).toBeVisible()
    },
})

export const NoChipWithoutSubject = meta.story({
    parameters: screenParameters,
    render: () => <AppAt to={HomeRoute.to} params={{ workspace: "acme" }} user={sampleUser} />,
    play: async (context) => {
        await settled(context)
        await openPalette(context.userEvent)
        await screen.findByRole("combobox")
        await expect(screen.queryByText(/^MOB-/)).toBeNull()
        await expect(document.querySelector("[role=dialog] p[title]")).toBeNull()
    },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    parameters: screenParameters,
    render: IssuePage,
    play: async (context) => {
        await settled(context)
        await waitFor(() => expect(document.querySelector("[role=dialog][hidden]")).not.toBeNull())
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                await closeWithEscape("[role=dialog]:not([hidden])")
            },
            run: () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true })),
        })
        await expect(p95).toBeLessThanOrEqual(DIALOG_BUDGET_MS)
    },
})

export const PerfType = meta.story({
    tags: ["perf", "!dev"],
    parameters: screenParameters,
    render: IssuePage,
    play: async (context) => {
        await settled(context)
        await waitFor(() => expect(document.querySelector("[role=dialog][hidden]")).not.toBeNull())
        await openPalette(context.userEvent)
        const input = (await screen.findByRole("combobox")) as HTMLInputElement
        const p95 = await p95ToFrameReady({
            prepare: () => context.userEvent.clear(input),
            run: () => typeInto(input, "a"),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
