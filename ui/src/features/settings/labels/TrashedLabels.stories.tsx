import { fn } from "storybook/test"
import { daysFromToday, sampleLabels } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { TrashedLabels } from "./TrashedLabels"

const labels = sampleLabels
    .slice(0, 3)
    .map((label, index) => ({ ...label, deleted_at: `${daysFromToday(-index - 1)}T10:00:00Z` }))

const meta = preview.meta({
    title: "Blocks/Labels/Trashed labels",
    component: TrashedLabels,
    parameters: { layout: "padded" },
    args: { labels, onRetry: fn(), onRestore: fn() },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})
export const Empty = meta.story({ args: { labels: [] } })
export const Loading = meta.story({ args: { labels: [], isLoading: true } })
export const ErrorState = meta.story({ name: "Error", args: { labels: [], error: "Request failed (500)" } })
export const LongName = meta.story({
    args: { labels: labels.map((label) => ({ ...label, name: "customer-reported regression in the billing export" })) },
})
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
