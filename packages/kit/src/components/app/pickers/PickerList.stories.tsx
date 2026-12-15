import { CircleDashed, SignalHigh, UserRound } from "lucide-react"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { closeWithEscape, PICKER_BUDGET_MS, p95ToFrameReady, press } from "../../../test/perf"
import { Button } from "../../ui/button"
import { Command, CommandList } from "../../ui/command"
import { PickerInput, PickerList, type PickerOption, PickerPopover, PickerTrail } from "./PickerList"

const fields: PickerOption[] = [
    { value: "status", label: "Status", icon: <CircleDashed className="text-fg-tertiary" />, shortcut: "s" },
    { value: "assignee", label: "Assignee", icon: <UserRound className="text-fg-tertiary" />, shortcut: "a" },
    { value: "priority", label: "Priority", icon: <SignalHigh className="text-fg-tertiary" />, shortcut: "p" },
]

const longLabels: PickerOption[] = [
    { value: "mobile", label: "Mobile" },
    { value: "web", label: "Web" },
    { value: "api", label: "Platform API" },
    { value: "infra", label: "Infrastructure and developer experience for every team" },
]

function OpenedByTriggerOrCode({ args }: { args: Parameters<typeof PickerList>[0] }) {
    const [open, setOpen] = useState(false)
    return (
        <div className="flex gap-2 p-4">
            <PickerPopover open={open} onOpenChange={setOpen} trigger={<Button variant="outline">Field</Button>}>
                <PickerList {...args} />
            </PickerPopover>
            <Button variant="outline" onClick={() => setOpen(true)}>
                Open by code
            </Button>
        </div>
    )
}

const meta = preview.meta({
    title: "Components/Picker list",
    tags: ["autodocs"],
    component: PickerList,
    args: {
        options: fields,
        isSelected: (value: string) => value === "priority",
        onSelect: fn(),
        placeholder: "Filter…",
        hotkey: "F",
    },
    render: (args) => (
        <div className="w-[260px] rounded-lg bg-popover shadow-medium ring-1 ring-line-primary">
            <PickerList {...args} />
        </div>
    ),
})

export const Default = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await expect(canvas.getByRole("option", { name: /Priority/ })).toHaveAttribute("aria-selected", "true")
        await userEvent.click(canvas.getByRole("option", { name: /Status/ }))
        await expect(args.onSelect).toHaveBeenCalledWith("status")
    },
})

export const SearchNarrows = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByPlaceholderText("Filter…"), "gnee")
        await expect(canvas.getAllByRole("option")).toHaveLength(1)
    },
})

export const SearchSkipsHiddenValues = meta.story({
    args: {
        options: [
            { value: "3f1c9a52-7d0e-4b8a-9c11-0e5a4f2b6d01", label: "Backlog" },
            { value: "__none", label: "No assignee" },
        ],
        isSelected: () => false,
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByPlaceholderText("Filter…"), "d0e")
        await waitFor(() => expect(canvas.getByText("No results")).toBeVisible())
    },
})

export const Empty = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByPlaceholderText("Filter…"), "zzz")
        await waitFor(() => expect(canvas.getByText("No results")).toBeVisible())
    },
})

export const ShortcutKey = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByPlaceholderText("Filter…"))
        await userEvent.keyboard("a")
        await expect(args.onSelect).toHaveBeenCalledWith("assignee")
    },
})

export const LongLabel = meta.story({
    args: { options: longLabels, isSelected: () => false },
})

export const WithoutSearch = meta.story({
    args: { searchable: false },
})

export const InPopover = meta.story({
    render: (args) => (
        <PickerPopover open trigger={<Button variant="outline">Field</Button>} onOpenChange={fn()}>
            <PickerList {...args} />
        </PickerPopover>
    ),
    parameters: { docs: { story: { inline: false, iframeHeight: "320px" } } },
})

export const WidePopover = meta.story({
    args: { options: longLabels, isSelected: () => false },
    render: (args) => (
        <PickerPopover open trigger={<Button variant="outline">Team</Button>} onOpenChange={fn()} className="w-[360px]">
            <PickerList {...args} />
        </PickerPopover>
    ),
    parameters: { docs: { story: { inline: false, iframeHeight: "280px" } } },
})

const manyIssues: PickerOption[] = Array.from({ length: 30 }, (_, index) => ({
    value: `issue-${index}`,
    label: `DEN-${index + 1} A long issue title that fills the whole row`,
}))

export const StaysInsideViewportOnSmallScreen = meta.story({
    args: { options: manyIssues, isSelected: () => false },
    render: (args) => (
        <div className="fixed inset-x-0 top-1/2 flex justify-center">
            <PickerPopover open trigger={<Button variant="outline">Mark as duplicate</Button>} onOpenChange={fn()}>
                <PickerList {...args} />
            </PickerPopover>
        </div>
    ),
    parameters: { layout: "fullscreen" },
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async () => {
        const popup = await screen.findByRole("dialog")
        await waitFor(() => {
            const { top, bottom, left, right } = popup.getBoundingClientRect()
            expect(top).toBeGreaterThanOrEqual(0)
            expect(left).toBeGreaterThanOrEqual(0)
            expect(bottom).toBeLessThanOrEqual(window.innerHeight)
            expect(right).toBeLessThanOrEqual(window.innerWidth)
        })
    },
})

export const ArrowKeysMoveActiveOption = meta.story({
    args: { options: longLabels, isSelected: (value: string) => value === "web" },
    play: async ({ canvas, userEvent }) => {
        const listbox = canvas.getByRole("listbox")

        await userEvent.click(canvas.getByPlaceholderText("Filter…"))
        await userEvent.keyboard("{ArrowDown}")
        const active = canvas.getByRole("option", { selected: true })
        await expect(active).toHaveTextContent("Platform API")
        await waitFor(() => expect(listbox).toHaveAttribute("aria-activedescendant", active.id))
    },
})

export const TypeaheadWithoutSearch = meta.story({
    args: { options: longLabels, isSelected: () => false, searchable: false },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.keyboard("i")
        const active = canvas.getByRole("option", { selected: true })
        await expect(active).toHaveTextContent("Infrastructure")
        await waitFor(() => expect(canvas.getByRole("listbox")).toHaveAttribute("aria-activedescendant", active.id))

        await userEvent.keyboard(" ")
        await expect(args.onSelect).toHaveBeenCalledWith("infra")
    },
})

export const Trail = meta.story({
    render: () => (
        <div className="flex w-[260px] flex-col gap-2 rounded-lg bg-popover p-2">
            <div className="flex">
                <PickerTrail meta="Wed, Dec 9" selected />
            </div>
            <div className="flex">
                <PickerTrail shortcut="s" />
            </div>
        </div>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByLabelText("Selected")).toBeVisible()
        await expect(canvas.getByText("Wed, Dec 9")).toBeVisible()
    },
})

export const Input = meta.story({
    render: () => (
        <Command className="w-[260px] rounded-lg bg-popover" shouldFilter={false}>
            <PickerInput value="" onValueChange={fn()} placeholder="Filter…" hotkey="F" />
            <CommandList />
        </Command>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByPlaceholderText("Filter…")).toBeVisible()
    },
})

export const OpensBesideTheTriggerOnPress = meta.story({
    render: (args) => <OpenedByTriggerOrCode args={args} />,
    play: async ({ canvas, userEvent }) => {
        // GIVEN a picker with a chip trigger and a button that opens it from code
        // WHEN the user presses the chip
        await userEvent.click(canvas.getByRole("button", { name: "Field" }))
        // THEN the options show in a popover beside the chip, not in a centered dialog
        await waitFor(() => expect(document.querySelector('[data-slot="popover-content"]')).not.toBeNull())
        await expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull()
    },
})

export const OpensCenteredWhenOpenedByCode = meta.story({
    render: (args) => <OpenedByTriggerOrCode args={args} />,
    play: async ({ canvas, userEvent }) => {
        // GIVEN a picker with a chip trigger and a button that opens it from code
        // WHEN the button has focus and the user presses Enter
        canvas.getByRole("button", { name: "Open by code" }).focus()
        await userEvent.keyboard("{Enter}")
        // THEN the options show in a dialog near the top with blur behind it, and the search box has focus
        const dialog = await waitFor(() => {
            const found = document.querySelector('[data-slot="dialog-content"]')
            if (!found) throw new Error("no dialog")
            return found
        })
        await expect(await screen.findByPlaceholderText("Filter…")).toHaveFocus()
        await expect(dialog.getBoundingClientRect().top).toBeLessThanOrEqual(window.innerHeight * 0.2)
        await expect(document.querySelector('[data-slot="dialog-overlay"]')).not.toBeNull()
        await expect(document.querySelector('[data-slot="popover-content"]')).toBeNull()
    },
})

export const EscapeFromCenteredReturnsFocus = meta.story({
    render: (args) => <OpenedByTriggerOrCode args={args} />,
    play: async ({ canvas, userEvent }) => {
        // GIVEN a picker opened from code by a focused button
        const opener = canvas.getByRole("button", { name: "Open by code" })
        opener.focus()
        await userEvent.keyboard("{Enter}")
        await screen.findByPlaceholderText("Filter…")
        // WHEN the user presses Escape
        await userEvent.keyboard("{Escape}")
        // THEN the dialog closes and the button has focus again
        await waitFor(() => expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull())
        await expect(opener).toHaveFocus()
    },
})

export const PerfOpenCentered = meta.story({
    tags: ["perf", "!dev"],
    render: (args) => <OpenedByTriggerOrCode args={args} />,
    play: async ({ canvas }) => {
        // GIVEN a picker opened from code
        // WHEN it opens and closes 100 times
        // THEN opening shows within the picker budget at p95
        const opener = await canvas.findByRole("button", { name: "Open by code" })
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape('[data-slot="dialog-content"]'),
            run: () => press(opener),
        })
        await expect(p95).toBeLessThanOrEqual(PICKER_BUDGET_MS)
    },
})
