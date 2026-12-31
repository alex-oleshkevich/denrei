import { EmptyState } from "@denrei/kit/components/app/chrome"
import { Button } from "@denrei/kit/components/ui/button"
import { ListFilter } from "lucide-react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { TrashList } from "./TrashList"
import { LONG_TITLE, sampleTrash, trashedIssue } from "./trash-sample"

const meta = preview.meta({
    title: "Blocks/Trash/Trash list",
    component: TrashList,
    args: { label: "Trashed issues", items: sampleTrash, onRetry: fn() },
    parameters: { bare: true },
    decorators: [
        (Story) => (
            <div className="@container/panel flex h-[600px] flex-col">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})
export const Empty = meta.story({ args: { items: [] } })
export const NoMatch = meta.story({
    args: {
        items: [],
        noMatch: (
            <EmptyState
                icon={<ListFilter />}
                title="No issues match"
                description="Try another filter or clear them all."
                action={<Button variant="outline">Clear filters</Button>}
            />
        ),
    },
})
export const Loading = meta.story({ args: { items: [], isLoading: true } })
export const ErrorState = meta.story({ name: "Error", args: { items: [], error: "Request failed (500)" } })
export const LongContent = meta.story({
    args: { items: [trashedIssue(1, { title: LONG_TITLE }), ...sampleTrash] },
})
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
