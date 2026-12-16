import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { WorkspaceNameScreen } from "./WorkspaceNameScreen"

const meta = preview.meta({
    component: WorkspaceNameScreen,
    title: "Blocks/Auth/Workspace name form",
    args: { defaultName: "Alex's workspace", onSubmit: fn(async () => undefined) },
})

export const Default = meta.story({})

export const SlugFollowsName = meta.story({})

export const SlugTaken = meta.story({
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(422, "Invalid", { slug: "The slug has already been taken." })
        }),
    },
})

export const PerfSubmitWithErrors = meta.story({
    tags: ["perf", "!dev"],
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(422, "Invalid", { slug: "Sample server message." })
        }),
    },
})

export const PerfNameToSlug = meta.story({
    tags: ["perf", "!dev"],
})
