import { expect, fn, screen, waitFor } from "storybook/test"
import { ApiError } from "@/lib/api"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { EditProjectsDialog } from "./EditProjectsDialog"

const API = sampleProjects[0]?.project_id ?? ""
const PAY = sampleProjects[2]?.project_id ?? ""
const GONE = "01900000-0000-7000-8000-0000000000ff"

const meta = preview.meta({
    title: "Blocks/Settings/Edit projects dialog",
    component: EditProjectsDialog,
    parameters: { layout: "centered" },
    args: {
        connection: { connection_id: "c-cli", name: "Laptop CLI", client_name: null, project_ids: [API, PAY] },
        projects: sampleProjects,
        onClose: fn(),
        onSave: fn(async () => undefined),
    },
})

export const Chosen = meta.story({
    play: async () => {
        await expect(await screen.findByRole("dialog", { name: "Projects for Laptop CLI" })).toBeVisible()
        await expect(screen.getByText("API, Payments")).toBeVisible()
    },
})

export const AllProjects = meta.story({
    args: { connection: { connection_id: "c-cli", name: "Laptop CLI", client_name: null, project_ids: null } },
    play: async ({ args, userEvent }) => {
        await userEvent.click(await screen.findByRole("button", { name: "Save" }))
        await expect(args.onSave).toHaveBeenCalledWith("c-cli", null)
    },
})

export const DeletedProjectsDropOut = meta.story({
    args: { connection: { connection_id: "c-cli", name: "Laptop CLI", client_name: null, project_ids: [PAY, GONE] } },
    play: async ({ args, userEvent }) => {
        await userEvent.click(await screen.findByRole("button", { name: "Save" }))
        await expect(args.onSave).toHaveBeenCalledWith("c-cli", [PAY])
    },
})

export const NoneLeft = meta.story({
    args: { connection: { connection_id: "c-cli", name: "Laptop CLI", client_name: null, project_ids: [GONE] } },
    play: async () => {
        await expect(await screen.findByRole("button", { name: "Save" })).toBeDisabled()
        await expect(screen.getByText("Choose at least one project.")).toBeVisible()
    },
})

export const SaveFailed = meta.story({
    args: { onSave: fn(async () => Promise.reject(new ApiError(422, "Pick a project of this workspace."))) },
    play: async ({ userEvent }) => {
        await userEvent.click(await screen.findByRole("button", { name: "Save" }))
        await waitFor(() => expect(screen.getByText("Pick a project of this workspace.")).toBeVisible())
    },
})

export const Closed = meta.story({
    args: { connection: undefined },
    play: async () => {
        await expect(screen.queryByRole("dialog")).toBeNull()
    },
})
