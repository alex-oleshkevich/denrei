import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import { sampleProjects } from "@/test/sample-data"
import { ScreenAt } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { CreatePlanDialog } from "./CreatePlanDialog"
import { largePlan, longPlan, samplePlan } from "./plans-sample"

const meta = preview.meta({
    title: "Blocks/Plans/Create plan dialog",
    component: CreatePlanDialog,
    args: {
        open: true,
        onOpenChange: fn(),
        workspace: "acme",
        plan: samplePlan,
        projects: sampleProjects,
        onCreate: fn(async () => undefined),
        onUndo: fn(),
    },
    parameters: { layout: "fullscreen" },
    render: (args) => (
        <ScreenAt path="/acme/plans/plan-offline">
            <CreatePlanDialog {...args} />
        </ScreenAt>
    ),
})

export const Open = meta.story({})

export const NoProject = meta.story({ args: { plan: { ...samplePlan, project: null } } })

export const ManyIssues = meta.story({ args: { plan: largePlan } })

export const LongText = meta.story({ args: { plan: longPlan } })

export const ServerError = meta.story({
    args: {
        onCreate: async () => {
            throw new ApiError(422, "The project was deleted.", { project_id: "Choose another project." })
        },
    },
})
