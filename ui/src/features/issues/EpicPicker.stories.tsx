import { Button } from "@denrei/kit/components/ui/button"
import { closeWithEscape, INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor, within } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EpicPicker, type EpicPickerProps } from "./EpicPicker"
import type { EpicData } from "./epics-data"

const epic = (epic_id: string, title: string, hue: EpicData["hue"], state: EpicData["state"]): EpicData => ({
    epic_id,
    project_id: "p1",
    title,
    description: "",
    lead_id: null,
    start_date: null,
    target_date: null,
    hue,
    state,
    counted_issues: 0,
    completed_issues: 0,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
})

const epics: EpicData[] = [
    epic("e1", "Offline sync", "blue", "in_progress"),
    epic("e2", "Payments v2", "green", "planned"),
    epic(
        "e3",
        "Onboarding redesign with a very long title that has to truncate in the picker row",
        "purple",
        "planned",
    ),
    epic("e4", "Launch site", "orange", "done"),
]

function Stateful(args: EpicPickerProps) {
    const [value, setValue] = useState(args.value)
    return (
        <EpicPicker
            {...args}
            value={value}
            onChange={(next) => {
                args.onChange(next)
                setValue(next)
            }}
        >
            <Button variant="outline">
                {epics.find((candidate) => candidate.epic_id === value)?.title ?? "No epic"}
            </Button>
        </EpicPicker>
    )
}

const meta = preview.meta({
    title: "Blocks/Issues/Epic picker",
    tags: ["autodocs"],
    component: EpicPicker,
    args: { value: "e2", epics, onChange: fn(), children: <button type="button">Epic</button> },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

export const Default = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Payments v2" }))
        await userEvent.keyboard("offline")
        await userEvent.keyboard("{Enter}")
        await expect(args.onChange).toHaveBeenCalledWith("e1")
        await waitFor(() =>
            expect(canvas.getByRole("button", { name: "Offline sync" })).toHaveAttribute("aria-expanded", "false"),
        )
    },
})

export const Open = meta.story({
    args: { open: true },
    parameters: { docs: { story: { inline: false, iframeHeight: "420px" } } },
    play: async () => {
        await waitFor(() => expect(screen.getByText("In progress")).toBeVisible())
        await expect(screen.getByText("Planned")).toBeVisible()
        await expect(screen.getByText("Done")).toBeVisible()
        await expect(
            within(screen.getByRole("option", { name: /Payments v2/ })).getByLabelText("Selected"),
        ).toBeVisible()
    },
})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })

export const NoEpicSelected = meta.story({
    args: { open: true, value: null },
    parameters: { docs: { story: { inline: false, iframeHeight: "420px" } } },
    play: async () => {
        const option = await screen.findByRole("option", { name: /No epic/ })
        await waitFor(() => expect(within(option).getByLabelText("Selected")).toBeVisible())
    },
})

export const PickNoEpic = meta.story({
    args: { open: true },
    parameters: { docs: { story: { inline: false, iframeHeight: "420px" } } },
    play: async ({ args, userEvent }) => {
        await userEvent.click(await screen.findByRole("option", { name: /No epic/ }))
        await expect(args.onChange).toHaveBeenCalledWith(null)
    },
})

export const Empty = meta.story({
    args: { open: true, epics: [], value: null },
    parameters: { docs: { story: { inline: false, iframeHeight: "200px" } } },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByPlaceholderText("Add to epic…"), "zzz")
        await waitFor(() => expect(screen.getByText("No epics found")).toBeVisible())
    },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Payments v2" })
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape("[data-slot=popover-content]"),
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
