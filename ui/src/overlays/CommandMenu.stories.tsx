import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { Keyboard, Moon, Search, Settings } from "lucide-react"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../.storybook/preview"
import { CommandMenu, type CommandMenuItem } from "./CommandMenu"

const onSelect = fn()

const commands: CommandMenuItem[] = [
    { id: "go-settings", title: "Go to settings", section: "Navigation", icon: Settings, hotkey: ["G", "S"] },
    { id: "toggle-theme", title: "Toggle theme", section: "General", icon: Moon, hotkey: "Mod+Shift+L" },
    { id: "show-shortcuts", title: "Show keyboard shortcuts", section: "General", icon: Keyboard, hotkey: "?" },
    { id: "open-menu", title: "Open command menu", section: "General", icon: Search },
]

function ControlledMenu({ defaultOpen }: { defaultOpen: boolean }) {
    const [open, setOpen] = useState(defaultOpen)
    return (
        <>
            <button type="button" onClick={() => setOpen(true)}>
                Open menu
            </button>
            <CommandMenu
                open={open}
                onOpenChange={setOpen}
                commands={commands}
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
    args: { open: true, onOpenChange: fn(), commands, onSelect },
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

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    render: () => <ControlledMenu defaultOpen={false} />,
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Open menu" })
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                if (screen.queryByRole("dialog")) {
                    document.activeElement?.dispatchEvent(
                        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
                    )
                    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
                }
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
