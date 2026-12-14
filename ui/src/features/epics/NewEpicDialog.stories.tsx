import { Button } from "@denrei/kit/components/ui/button"
import {
    closeWithEscape,
    DIALOG_BUDGET_MS,
    INTERACTION_BUDGET_MS,
    OVERLAY_BUDGET_MS,
    p95ToFrameReady,
    press,
    typeInto,
} from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import { ApiError } from "@/lib/api"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { sampleEpic, samplePeople } from "./epics-sample"
import { NewEpicDialog, type NewEpicDialogProps } from "./NewEpicDialog"

const created = sampleEpic({ epic_id: "e1", title: "Offline sync", lead_id: null, target_date: null })

const meta = preview.meta({
    title: "Blocks/Epics/New epic dialog",
    component: NewEpicDialog,
    args: {
        open: true,
        onOpenChange: fn(),
        projects: sampleProjects,
        projectId: sampleProjects[1]?.project_id ?? "",
        onProjectChange: fn(),
        assignable: samplePeople,
        onCreate: fn(async () => created),
        onOpenEpic: fn(),
    },
    parameters: { layout: "fullscreen" },
})

const dialog = () => screen.findByRole("dialog", { name: "New epic" })
const createButton = () => screen.getByRole("button", { name: /^Create epic/ })

async function fillTitle(userEvent: { type: (element: Element, text: string) => Promise<void> }, title: string) {
    await userEvent.type(await screen.findByLabelText("Title"), title)
}

export const Open = meta.story({
    play: async () => {
        await dialog()
        await expect(screen.getByLabelText("Title")).toHaveFocus()
        await expect(createButton()).toBeDisabled()
        await expect(screen.getByRole("radio", { name: "indigo" })).toBeChecked()
    },
})

export const Filled = meta.story({
    play: async ({ userEvent }) => {
        await fillTitle(userEvent, "Offline sync")
        await expect(createButton()).toBeEnabled()
    },
})

export const Creates = meta.story({
    play: async ({ args, userEvent }) => {
        await fillTitle(userEvent, "  Offline sync ")
        await userEvent.click(createButton())
        await waitFor(() =>
            expect(args.onCreate).toHaveBeenCalledWith({
                title: "Offline sync",
                description: "",
                hue: "indigo",
                lead_id: null,
                start_date: null,
                target_date: null,
            }),
        )
        await waitFor(() => expect(args.onOpenChange).toHaveBeenCalledWith(false))
    },
})

export const ServerErrorOnField = meta.story({
    args: {
        onCreate: async () => {
            throw new ApiError(422, "The target date is invalid.", {
                target_date: "The target date cannot be before the start date.",
            })
        },
    },
    play: async ({ userEvent }) => {
        await fillTitle(userEvent, "Offline sync")
        await userEvent.click(createButton())
        await waitFor(() => expect(screen.getByText("The target date cannot be before the start date.")).toBeVisible())
    },
})

export const TitleError = meta.story({
    args: {
        onCreate: async () => {
            throw new ApiError(422, "The title is invalid.", {
                title: "The title may not be greater than 255 characters.",
            })
        },
    },
    play: async ({ userEvent }) => {
        await fillTitle(userEvent, "Offline sync")
        await userEvent.click(createButton())
        await waitFor(() => expect(screen.getByText("The title may not be greater than 255 characters.")).toBeVisible())
        await expect(screen.getByLabelText("Title")).toBeInvalid()
    },
})

export const NetworkError = meta.story({
    args: {
        onCreate: async () => {
            throw new TypeError("Failed to fetch")
        },
    },
    play: async ({ userEvent }) => {
        await fillTitle(userEvent, "Offline sync")
        await userEvent.click(createButton())
        await waitFor(() => expect(screen.getByText("Could not reach the server. Try again.")).toBeVisible())
    },
})

export const Creating = meta.story({
    args: { onCreate: () => new Promise(() => undefined) },
    play: async ({ userEvent }) => {
        await fillTitle(userEvent, "Offline sync")
        await userEvent.click(createButton())
        await expect(await screen.findByRole("button", { name: "Creating…" })).toBeDisabled()
    },
})

export const LongTitle = meta.story({
    play: async ({ userEvent }) => {
        await fillTitle(userEvent, "Offline-first sync of the last seven days of issues for the mobile app on a plane")
        await expect(createButton()).toBeEnabled()
    },
})

export const PickLead = meta.story({
    play: async ({ userEvent }) => {
        await userEvent.click(await screen.findByRole("button", { name: /Lead$/ }))
        await userEvent.click(await screen.findByRole("option", { name: new RegExp(samplePeople[0]?.name ?? "") }))
        await expect(screen.getByRole("button", { name: new RegExp(samplePeople[0]?.name ?? "") })).toBeVisible()
    },
})

export const DatesInWords = meta.story({
    play: async ({ userEvent }) => {
        await userEvent.click(await screen.findByRole("button", { name: "Start date" }))
        await userEvent.type(await screen.findByPlaceholderText(/next friday/), "tomorrow{Enter}")
        await waitFor(() => expect(screen.getByRole("button", { name: /^Start \w{3} \d{1,2}$/ })).toBeVisible())
        await userEvent.click(screen.getByRole("button", { name: "Target date" }))
        await userEvent.click(await screen.findByRole("option", { name: /^Next week/ }))
        await waitFor(() => expect(screen.getByRole("button", { name: /^Target \w{3} \d{1,2}$/ })).toBeVisible())
    },
})

export const DatesOpen = meta.story({
    play: async ({ userEvent }) => {
        await userEvent.click(await screen.findByRole("button", { name: "Start date" }))
        await userEvent.type(await screen.findByPlaceholderText(/next friday/), "blorp")
        await expect(await screen.findByText("Can’t read “blorp” as a date")).toBeVisible()
    },
})

export const Dark = meta.story({ ...Filled.input, globals: { theme: "dark" } })

export const DatesOpenDark = meta.story({ ...DatesOpen.input, globals: { theme: "dark" } })

export const ServerErrorOnFieldDark = meta.story({ ...ServerErrorOnField.input, globals: { theme: "dark" } })

function OpenFromButton(args: NewEpicDialogProps) {
    const [isOpen, setIsOpen] = useState(false)
    return (
        <>
            <Button onClick={() => setIsOpen(true)}>New epic</Button>
            <NewEpicDialog {...args} open={isOpen} onOpenChange={setIsOpen} />
        </>
    )
}

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    render: (args) => <OpenFromButton {...args} />,
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "New epic" })
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape("[role=dialog]"),
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(DIALOG_BUDGET_MS)
    },
})

export const PerfTitleKeystroke = meta.story({
    tags: ["perf", "!dev"],
    play: async () => {
        const input = (await screen.findByLabelText("Title")) as HTMLInputElement
        const p95 = await p95ToFrameReady({ run: () => typeInto(input, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

export const PerfOpenLeadPicker = meta.story({
    tags: ["perf", "!dev"],
    play: async () => {
        const trigger = await screen.findByRole("button", { name: /Lead$/ })
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape("[data-slot=popover-content]"),
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})

export const PerfOpenDatePicker = meta.story({
    tags: ["perf", "!dev"],
    play: async () => {
        const trigger = await screen.findByRole("button", { name: "Start date" })
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape("[data-slot=popover-content]"),
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})
