import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { WorkspaceSection } from "./WorkspaceSection"

const onChangeCloseDays = fn()

const meta = preview.meta({
    title: "Blocks/Settings/Workspace",
    component: WorkspaceSection,
    parameters: { layout: "padded" },
    args: { sessionCloseDays: 3, onChangeCloseDays },
    decorators: [
        (Story) => (
            <div className="max-w-2xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const ChangeDays = meta.story({})

export const SingleDay = meta.story({ args: { sessionCloseDays: 1 } })

export const Loading = meta.story({ args: { isLoading: true } })

export const Failed = meta.story({
    args: { error: "Could not load the workspace settings. Try again.", onRetry: fn() },
})
