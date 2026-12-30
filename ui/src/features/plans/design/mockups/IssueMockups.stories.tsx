import { fn } from "storybook/test"
import preview from "../../../../../.storybook/preview"
import { IssueMockups } from "./IssueMockups"

const retryScreen = { mockup_id: "mockup-retry", key: "MCK-1", name: "Retry a payment", is_approved: true }

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/Issue mockups",
    component: IssueMockups,
    args: {
        workspace: "acme",
        mockups: [
            retryScreen,
            {
                mockup_id: "mockup-history",
                key: "MCK-12",
                name: "The history of every payment that was retried, with a long name",
                is_approved: false,
            },
        ],
        isLoading: false,
        hasError: false,
        onRetry: fn(),
    },
    decorators: [
        (Story) => (
            <div className="w-64">
                <Story />
            </div>
        ),
    ],
})

export const Several = meta.story({})
export const Loading = meta.story({ args: { mockups: [], isLoading: true } })
export const ErrorState = meta.story({ name: "Error", args: { mockups: [], hasError: true } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
