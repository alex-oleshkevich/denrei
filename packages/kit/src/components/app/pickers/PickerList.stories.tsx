import { CircleDashed, SignalHigh, UserRound } from "lucide-react"
import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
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

export const Default = meta.story({})

export const SearchNarrows = meta.story({})

export const DisabledOption = meta.story({
    args: { options: [...fields, { value: "epic", label: "Epic", meta: "Locked", disabled: true }] },
})

export const SearchSkipsHiddenValues = meta.story({
    args: {
        options: [
            { value: "3f1c9a52-7d0e-4b8a-9c11-0e5a4f2b6d01", label: "Backlog" },
            { value: "__none", label: "No assignee" },
        ],
        isSelected: () => false,
    },
})

export const Empty = meta.story({})

export const ShortcutKey = meta.story({})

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
})

export const ArrowKeysMoveActiveOption = meta.story({
    args: { options: longLabels, isSelected: (value: string) => value === "web" },
})

export const TypeaheadWithoutSearch = meta.story({
    args: { options: longLabels, isSelected: () => false, searchable: false },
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
})

export const Input = meta.story({
    render: () => (
        <Command className="w-[260px] rounded-lg bg-popover" shouldFilter={false}>
            <PickerInput value="" onValueChange={fn()} placeholder="Filter…" hotkey="F" />
            <CommandList />
        </Command>
    ),
})

export const OpensBesideTheTriggerOnPress = meta.story({
    render: (args) => <OpenedByTriggerOrCode args={args} />,
})

export const OpensCenteredWhenOpenedByCode = meta.story({
    render: (args) => <OpenedByTriggerOrCode args={args} />,
})

export const EscapeFromCenteredReturnsFocus = meta.story({
    render: (args) => <OpenedByTriggerOrCode args={args} />,
})

export const PerfOpenCentered = meta.story({
    tags: ["perf", "!dev"],
    render: (args) => <OpenedByTriggerOrCode args={args} />,
})
