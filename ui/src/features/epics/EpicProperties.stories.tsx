import { closeWithEscape, INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EpicProperties } from "./EpicProperties"
import { sampleEpic, samplePeople } from "./epics-sample"

const epic = sampleEpic({
    epic_id: "e1",
    title: "Offline sync",
    hue: "indigo",
    start_date: "2026-11-03",
    target_date: "2026-12-05",
})

const meta = preview.meta({
    title: "Blocks/Epics/Epic properties",
    component: EpicProperties,
    args: { epic, assignable: samplePeople, people: samplePeople, onChange: fn() },
    decorators: [
        (Story) => (
            <div className="w-72 p-4">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("In progress")).toBeVisible()
        await expect(canvas.getByRole("button", { name: /Jonas Berg/ })).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Start Nov 3" })).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Target Dec 5" })).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Color: indigo" })).toBeVisible()
    },
})

export const NoLeadNoDates = meta.story({
    args: { epic: { ...epic, lead_id: null, start_date: null, target_date: null, state: "planned" } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /Lead$/ })).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Start date" })).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Target date" })).toBeVisible()
    },
})

export const LeadLeftTheWorkspace = meta.story({
    args: { epic: { ...epic, lead_id: "gone" } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /Lead$/ })).toBeVisible()
    },
})

export const Done = meta.story({ args: { epic: { ...epic, state: "done" } } })

export const ChangesLead = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Jonas Berg/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Ana Kim/ }))
        await expect(args.onChange).toHaveBeenCalledWith({ lead_id: samplePeople[1]?.id })
    },
})

export const ClearsLead = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Jonas Berg/ }))
        await userEvent.click(await screen.findByRole("option", { name: /No lead/ }))
        await expect(args.onChange).toHaveBeenCalledWith({ lead_id: null })
    },
})

export const TargetBeforeStartKeepsSaved = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Target Dec 5" }))
        await userEvent.type(await screen.findByPlaceholderText(/next friday/), "Nov 20 2026{Enter}")
        await waitFor(() => expect(args.onChange).toHaveBeenCalledWith({ target_date: "2026-11-20" }))
        await expect(canvas.getByRole("button", { name: "Target Dec 5" })).toBeVisible()
    },
})

export const DateInWords = meta.story({
    args: { epic: { ...epic, start_date: null } },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Start date" }))
        await userEvent.type(await screen.findByPlaceholderText(/next friday/), "tomorrow{Enter}")
        await waitFor(() =>
            expect(args.onChange).toHaveBeenCalledWith({ start_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }),
        )
    },
})

export const UnreadableDate = meta.story({
    args: { epic: { ...epic, start_date: null } },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Start date" }))
        await userEvent.type(await screen.findByPlaceholderText(/next friday/), "blorp")
        await expect(await screen.findByText("Can’t read “blorp” as a date")).toBeVisible()
        await expect(args.onChange).not.toHaveBeenCalled()
    },
})

export const ClearsStartDate = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Start Nov 3" }))
        await userEvent.click(await screen.findByRole("option", { name: "Remove start date" }))
        await expect(args.onChange).toHaveBeenCalledWith({ start_date: null })
    },
})

export const ColorOpen = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Color: indigo" }))
        await expect(await screen.findByRole("radio", { name: "indigo" })).toBeChecked()
        await userEvent.click(screen.getByRole("radio", { name: "teal" }))
        await expect(args.onChange).toHaveBeenCalledWith({ hue: "teal" })
    },
})

export const Dark = meta.story({ ...Default.input, globals: { theme: "dark" } })

export const PerfOpenLeadPicker = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: /Jonas Berg/ })
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape("[data-slot=popover-content]"),
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
