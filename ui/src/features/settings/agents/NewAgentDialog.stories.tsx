import { Button } from "@denrei/kit/components/ui/button"
import { DIALOG_BUDGET_MS, INTERACTION_BUDGET_MS, p95ToFrameReady, press, typeInto } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../../.storybook/preview"
import { NewAgentDialog, type NewAgentDialogProps } from "./NewAgentDialog"

const atLimit = "A workspace has at most 50 agents."
const invalidName = "The name field is required."

function NewAgentDialogDemo({ open = false, ...props }: Partial<NewAgentDialogProps>) {
    const [isOpen, setIsOpen] = useState(open)
    return (
        <>
            <Button variant="outline" onClick={() => setIsOpen(true)}>
                New agent
            </Button>
            <NewAgentDialog
                open={isOpen}
                onOpenChange={setIsOpen}
                onCreate={fn(async (_name: string) => undefined)}
                {...props}
            />
        </>
    )
}

const meta = preview.meta({
    title: "Blocks/Settings/New agent dialog",
    component: NewAgentDialogDemo,
    parameters: { layout: "centered" },
})

export const Empty = meta.story({
    args: { open: true },
    play: async ({ userEvent }) => {
        await waitFor(() => expect(screen.getByLabelText("Name")).toHaveFocus())
        await expect(screen.getByRole("button", { name: "Create agent" })).toBeEnabled()
        await userEvent.keyboard("Builder")
        await expect(screen.getByLabelText("Name")).toHaveValue("Builder")
    },
})

export const KeysRightAfterOpen = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "New agent" }))
        await expect(screen.getByLabelText("Name")).toHaveFocus()
        await userEvent.keyboard("Builder")
        await expect(screen.getByLabelText("Name")).toHaveValue("Builder")
    },
})

export const ReopenAfterEscape = meta.story({
    args: {
        onCreate: () => Promise.reject(new ApiError(422, "The given data was invalid.", { name: atLimit })),
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "New agent" }))
        await userEvent.type(await screen.findByLabelText("Name"), "Builder{Enter}")
        await expect(await screen.findByText(atLimit)).toBeVisible()
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
        await userEvent.click(canvas.getByRole("button", { name: "New agent" }))
        await expect(await screen.findByLabelText("Name")).toHaveValue("")
        await expect(screen.queryByText(atLimit)).not.toBeInTheDocument()
    },
})

export const EmptySubmit = meta.story({
    args: {
        open: true,
        onCreate: () => Promise.reject(new ApiError(422, "The given data was invalid.", { name: invalidName })),
    },
    play: async ({ userEvent }) => {
        await userEvent.click(await screen.findByRole("button", { name: "Create agent" }))
        await expect(await screen.findByText(invalidName)).toBeVisible()
        await expect(screen.getByLabelText("Name")).toBeInvalid()
    },
})

export const Creates = meta.story({
    args: { open: true, onCreate: fn(async (_name: string) => undefined) },
    play: async ({ args, userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Name"), "  Builder {Enter}")
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
        await expect(args.onCreate).toHaveBeenCalledWith("Builder")
    },
})

export const InvalidName = meta.story({
    args: {
        open: true,
        onCreate: () => Promise.reject(new ApiError(422, "The given data was invalid.", { name: invalidName })),
    },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Name"), "   {Enter}")
        await waitFor(() => expect(screen.getByText(invalidName)).toBeVisible())
        await expect(screen.getByLabelText("Name")).toBeInvalid()
    },
})

export const AtLimit = meta.story({
    args: {
        open: true,
        onCreate: () => Promise.reject(new ApiError(422, "The given data was invalid.", { name: atLimit })),
    },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Name"), "Builder{Enter}")
        await waitFor(() => expect(screen.getByText(atLimit)).toBeVisible())
        await expect(screen.getByRole("dialog", { name: "New agent" })).toBeVisible()
    },
})

export const Saving = meta.story({
    args: { open: true, onCreate: () => new Promise(() => undefined) },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Name"), "Builder")
        await userEvent.click(screen.getByRole("button", { name: "Create agent" }))
        await expect(await screen.findByRole("button", { name: "Creating…" })).toBeDisabled()
    },
})

export const Dark = meta.story({ args: { open: true }, globals: { theme: "dark" } })

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "New agent" })
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                if (screen.queryByRole("dialog")) press(await screen.findByRole("button", { name: "Cancel" }))
                await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(DIALOG_BUDGET_MS)
    },
})

export const PerfType = meta.story({
    tags: ["perf", "!dev"],
    args: { open: true },
    play: async () => {
        const field = (await screen.findByLabelText("Name")) as HTMLInputElement
        const p95 = await p95ToFrameReady({ run: () => typeInto(field, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
