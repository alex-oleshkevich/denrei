import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import { sampleProjects } from "@/test/sample-data"
import { ScreenAt } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { CreatePlanDialog } from "./CreatePlanDialog"
import { sampleFacts } from "./facts/facts-sample"
import { createdPlan, largePlan, longPlan, pickedPlan, samplePlan } from "./plans-sample"

const meta = preview.meta({
    title: "Blocks/Plans/Create plan dialog",
    component: CreatePlanDialog,
    args: {
        open: true,
        onOpenChange: fn(),
        workspace: "acme",
        plan: samplePlan,
        projects: sampleProjects,
        facts: sampleFacts,
        onMoveToNow: fn(),
        onCreate: fn(async () => 1),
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

export const ExistingEpic = meta.story({ args: { plan: pickedPlan } })

export const NothingToCreate = meta.story({ args: { plan: createdPlan } })

export const NoProject = meta.story({ args: { plan: { ...samplePlan, project: null } } })

export const ManyIssues = meta.story({ args: { plan: largePlan } })

export const LongText = meta.story({ args: { plan: longPlan } })

const firstIssueId = samplePlan.issues[0]?.plan_item_id ?? ""

export const WaitsForLater = meta.story({
    args: {
        plan: {
            ...samplePlan,
            issues: samplePlan.issues.map((issue, index) => ({
                ...issue,
                is_later: index === 0,
                blocked_by: index === 1 ? [firstIssueId] : [],
                issue: null,
            })),
        },
    },
})

export const ServerError = meta.story({
    args: {
        onCreate: async () => {
            throw new ApiError(422, "The project was deleted.", { project_id: "Choose another project." })
        },
    },
})
