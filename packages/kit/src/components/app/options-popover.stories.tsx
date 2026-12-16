import { ListFilter } from "lucide-react"
import { useState } from "react"
import preview from "../../../.storybook/preview"
import { Switch } from "../ui/switch"
import { OptionRow, OptionsPopover } from "./options-popover"
import { OptionSelect } from "./settings/select"

const STATUS_OPTIONS = [
    { value: "all", label: "All" },
    { value: "active", label: "Active" },
    { value: "backlog", label: "Backlog" },
]

function Options() {
    const [status, setStatus] = useState("all")
    const [trashed, setTrashed] = useState(false)
    return (
        <OptionsPopover label="Filters" icon={<ListFilter />}>
            <OptionRow label="Status">
                <OptionSelect label="Status" value={status} options={STATUS_OPTIONS} onChange={setStatus} />
            </OptionRow>
            <OptionRow label="Trashed">
                <Switch size="sm" aria-label="Trashed" checked={trashed} onCheckedChange={setTrashed} />
            </OptionRow>
        </OptionsPopover>
    )
}

const meta = preview.meta({
    component: OptionsPopover,
    title: "Components/Options popover",
    tags: ["autodocs"],
    args: { label: "Filters", icon: <ListFilter />, children: null },
    render: () => (
        <div className="flex justify-end p-4">
            <Options />
        </div>
    ),
})

export const Closed = meta.story()

export const Open = meta.story({})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })

export const OpenMobile = meta.story({
    ...Open.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})
