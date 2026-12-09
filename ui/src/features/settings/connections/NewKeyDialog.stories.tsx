import { Button } from "@denrei/kit/components/ui/button"
import { OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import { ApiError } from "@/lib/api"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { NewKeyDialog, type NewKeyDialogProps } from "./ConnectionsSection"

function NewKeyDialogDemo({ open = false, ...props }: Partial<NewKeyDialogProps>) {
    const [isOpen, setIsOpen] = useState(open)
    return (
        <>
            <Button variant="outline" onClick={() => setIsOpen(true)}>
                New API key
            </Button>
            <NewKeyDialog
                open={isOpen}
                onOpenChange={setIsOpen}
                projects={sampleProjects}
                onCreate={fn(async () => "dr_key_sample")}
                {...props}
            />
        </>
    )
}

const meta = preview.meta({
    title: "Blocks/Settings/New API key dialog",
    component: NewKeyDialogDemo,
    parameters: { layout: "centered" },
})

export const Open = meta.story({
    args: { open: true },
    play: async ({ userEvent }) => {
        await expect(await screen.findByRole("button", { name: "Create key" })).toBeDisabled()
        await userEvent.type(screen.getByLabelText("Key name"), "Laptop CLI")
        await expect(screen.getByRole("button", { name: "Create key" })).toBeEnabled()
    },
})

export const ChosenProjects = meta.story({
    args: { open: true, onCreate: fn(async () => "dr_key_sample") },
    play: async ({ args, userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Key name"), "Laptop CLI")
        await userEvent.click(screen.getByRole("button", { name: "Projects: All projects" }))
        await userEvent.click(await screen.findByRole("option", { name: "Chosen projects" }))
        await expect(screen.getByRole("button", { name: "Create key" })).toBeDisabled()
        await userEvent.click(screen.getByRole("button", { name: /^Chosen projects: / }))
        await userEvent.click(await screen.findByRole("option", { name: "Payments" }))
        await userEvent.keyboard("{Escape}")
        await userEvent.click(screen.getByRole("button", { name: "Create key" }))
        await expect(args.onCreate).toHaveBeenCalledWith(
            expect.objectContaining({ project_ids: [sampleProjects[2]?.project_id] }),
        )
    },
})

export const Creating = meta.story({
    args: { open: true, onCreate: () => new Promise(() => undefined) },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Key name"), "Laptop CLI")
        await userEvent.click(screen.getByRole("button", { name: "Create key" }))
        await expect(await screen.findByRole("button", { name: "Creating…" })).toBeDisabled()
    },
})

export const ServerError = meta.story({
    args: {
        open: true,
        onCreate: () => Promise.reject(new ApiError(422, "Name is too long")),
    },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Key name"), "Laptop CLI")
        await userEvent.click(screen.getByRole("button", { name: "Create key" }))
        await waitFor(() => expect(screen.getByText("Name is too long")).toBeVisible())
    },
})

/** Just created: the token shows once, with a copy button. */
export const TokenShown = meta.story({
    args: { open: true },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Key name"), "Laptop CLI")
        await userEvent.click(screen.getByRole("button", { name: "Create key" }))
        await waitFor(() => expect(screen.getByDisplayValue("dr_key_sample")).toBeVisible())
        await expect(screen.getByText(/can't be shown again/)).toBeVisible()
        await expect(screen.getByRole("button", { name: "Copy key" })).toBeVisible()
    },
})

/** Opening the dialog shows within one 120 Hz frame. */
export const PerfOpenDialog = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "New API key" })
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                const dialog = screen.queryByRole("dialog")
                if (dialog) press(screen.getByRole("button", { name: "Close" }))
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})
