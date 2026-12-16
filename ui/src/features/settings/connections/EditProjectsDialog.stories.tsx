import { fn } from "storybook/test"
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

export const Chosen = meta.story({})

export const AllProjects = meta.story({
    args: { connection: { connection_id: "c-cli", name: "Laptop CLI", client_name: null, project_ids: null } },
})

export const DeletedProjectsDropOut = meta.story({
    args: { connection: { connection_id: "c-cli", name: "Laptop CLI", client_name: null, project_ids: [PAY, GONE] } },
})

export const NoneLeft = meta.story({
    args: { connection: { connection_id: "c-cli", name: "Laptop CLI", client_name: null, project_ids: [GONE] } },
})

export const SaveFailed = meta.story({
    args: { onSave: fn(async () => Promise.reject(new ApiError(422, "Pick a project of this workspace."))) },
})

export const Closed = meta.story({
    args: { connection: undefined },
})
