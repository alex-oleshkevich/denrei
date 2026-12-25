import { fn } from "storybook/test"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../../../.storybook/preview"
import { samplePlan } from "../../plans-sample"
import { queueMockup } from "./mockups-sample"
import { NewMockupDialog } from "./NewMockupDialog"

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/New mockup dialog",
    component: NewMockupDialog,
    args: {
        projects: sampleProjects,
        onCreate: fn(async () => queueMockup),
        onCreated: fn(),
        onClose: fn(),
    },
})

export const Default = meta.story({})

/** It goes into the plan, so nobody has to choose a project. */
export const InAPlan = meta.story({ args: { plan: samplePlan } })

export const SaveFails = meta.story({
    args: {
        onCreate: fn(async () => {
            throw new Error("Network error")
        }),
    },
})
