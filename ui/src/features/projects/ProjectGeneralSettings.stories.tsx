import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { ProjectGeneralSettings } from "./ProjectGeneralSettings"
import type { ProjectData } from "./projects-data"

const project: ProjectData = {
    project_id: "p-api",
    key: "API",
    name: "API",
    hue: "teal",
    close_on_merge: true,
    require_passed_criteria: true,
    wake_on_ci_errors: false,
    wake_on_reviews: false,
    repositories: [],
    version_scheme: "none",
    calver_format: "YYYYMMDD.PATCH",
}

const meta = preview.meta({
    component: ProjectGeneralSettings,
    title: "Blocks/Projects/General settings",
    args: { project, onSave: fn(async () => undefined) },
    decorators: [
        (Story) => (
            <div className="mx-auto w-full max-w-[688px] p-4">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const Edited = meta.story({})

export const KeyError = meta.story({
    args: {
        onSave: async () => {
            throw new ApiError(422, "The key is invalid.", { key: "This key is already in use." })
        },
    },
})

export const Saving = meta.story({
    args: { onSave: () => new Promise(() => undefined) },
})

export const LongName = meta.story({
    args: { project: { ...project, name: "An extremely long project name that goes past the width of the card" } },
})

export const LongUnbrokenName = meta.story({
    args: { project: { ...project, name: "p".repeat(64) } },
})
