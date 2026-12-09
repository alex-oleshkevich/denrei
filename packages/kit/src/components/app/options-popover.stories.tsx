import { ListFilter } from "lucide-react"
import { useState } from "react"
import { expect, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "../../test/perf"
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

export const Open = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await waitFor(() => expect(screen.getByRole("dialog", { name: "Filters" })).toBeVisible())
        await userEvent.click(screen.getByRole("button", { name: "Status: All" }))
        await userEvent.click(await screen.findByRole("option", { name: "Active" }))
        await expect(screen.getByRole("button", { name: "Status: Active" })).toBeVisible()
        await userEvent.click(screen.getByRole("switch", { name: "Trashed" }))
        await expect(screen.getByRole("switch", { name: "Trashed" })).toBeChecked()
    },
})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })

export const OpenMobile = meta.story({
    ...Open.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Filters" })
        const p95 = await p95ToFrameReady({
            prepare: () => {
                if (trigger.getAttribute("aria-expanded") === "true") press(trigger)
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})
