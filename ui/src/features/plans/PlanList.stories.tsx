import { fn } from "storybook/test"
import { KeyboardHost } from "@/test/keyboard-host"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { PlanList } from "./PlanList"
import { samplePlans } from "./plans-sample"

const meta = preview.meta({
    title: "Blocks/Plans/Plans list",
    component: PlanList,
    args: {
        workspace: "acme",
        plans: samplePlans,
        projects: sampleProjects,
        isLoading: false,
        onRetry: fn(),
        query: "",
        onClearSearch: fn(),
        onRename: fn(),
        onRemove: fn(),
        onSetProject: fn(),
        onOpenPlan: fn(),
    },
    decorators: [
        (Story) => (
            <div className="@container/panel flex h-[480px] w-full flex-col">
                <KeyboardHost />
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const NoMatch = meta.story({ args: { query: "nothing like this" } })

export const Empty = meta.story({ args: { plans: [] } })

export const Loading = meta.story({ args: { plans: [], isLoading: true } })

export const LoadError = meta.story({ args: { plans: [], error: "Could not load plans. Try again." } })
