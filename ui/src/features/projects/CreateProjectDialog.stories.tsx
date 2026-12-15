import { Button } from "@denrei/kit/components/ui/button"
import { INTERACTION_BUDGET_MS, p95ToFrameReady, typeInto } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { CreateProjectDialog, type CreateProjectDialogProps } from "./CreateProjectDialog"

const onCreate = fn(async () => undefined)

function CreateProjectDialogDemo({ open = false, ...props }: Partial<CreateProjectDialogProps>) {
    const [isOpen, setIsOpen] = useState(open)
    return (
        <>
            <Button variant="outline" onClick={() => setIsOpen(true)}>
                New project
            </Button>
            <CreateProjectDialog open={isOpen} onOpenChange={setIsOpen} onCreate={onCreate} {...props} />
        </>
    )
}

const meta = preview.meta({
    title: "Blocks/Projects/Create project dialog",
    component: CreateProjectDialogDemo,
    parameters: { layout: "centered" },
})

export const Default = meta.story({
    args: { open: true },
    play: async () => {
        await expect(await screen.findByRole("button", { name: "Create project" })).toBeEnabled()
    },
})

export const SuggestsKey = meta.story({
    args: { open: true },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Name"), "Mobile app")
        await expect(screen.getByLabelText("Key")).toHaveValue("MA")
        await userEvent.clear(screen.getByLabelText("Key"))
        await userEvent.type(screen.getByLabelText("Key"), "mob")
        await userEvent.type(screen.getByLabelText("Name"), " v2")
        await expect(screen.getByLabelText("Key")).toHaveValue("MOB")
        await expect(screen.getByRole("button", { name: "Create project" })).toBeEnabled()
    },
})

export const KeyError = meta.story({
    args: {
        open: true,
        onCreate: async () => {
            throw new ApiError(422, "The key is invalid.", { key: "This key is already in use." })
        },
    },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Name"), "Payments")
        await userEvent.click(screen.getByRole("button", { name: "Create project" }))
        await waitFor(() => expect(screen.getByText("This key is already in use.")).toBeVisible())
        await expect(screen.getByLabelText("Key")).toBeInvalid()
    },
})

export const Creating = meta.story({
    args: { open: true, onCreate: () => new Promise(() => undefined) },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Name"), "Payments")
        await userEvent.click(screen.getByRole("button", { name: "Create project" }))
        await expect(await screen.findByRole("button", { name: "Creating…" })).toBeDisabled()
    },
})

export const NetworkError = meta.story({
    args: {
        open: true,
        onCreate: async () => {
            throw new TypeError("Failed to fetch")
        },
    },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Name"), "Payments")
        await userEvent.click(screen.getByRole("button", { name: "Create project" }))
        await waitFor(() => expect(screen.getByText("Could not reach the server. Try again.")).toBeVisible())
    },
})

export const LongName = meta.story({
    args: { open: true },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Name"), "A very long project name that keeps going on")
        await expect(screen.getByRole("button", { name: "Create project" })).toBeEnabled()
    },
})

export const Opens = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "New project" }))
        await screen.findByRole("dialog", { name: "New project" })
    },
})

export const PerfTypeName = meta.story({
    tags: ["perf", "!dev"],
    args: { open: true },
    play: async () => {
        const name = await screen.findByLabelText<HTMLInputElement>("Name")
        const p95 = await p95ToFrameReady({ run: () => typeInto(name, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
