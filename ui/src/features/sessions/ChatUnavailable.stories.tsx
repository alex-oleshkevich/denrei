import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ChatUnavailable } from "./ChatUnavailable"

const meta = preview.meta({
    title: "Blocks/Sessions/Chat unavailable",
    component: ChatUnavailable,
    args: { isLoading: false, notFound: false, error: undefined, retry: fn(), onNewChat: fn() },
    decorators: [
        (Story) => (
            <div className="flex h-72 w-96 flex-col">
                <Story />
            </div>
        ),
    ],
})

export const Loading = meta.story({ args: { isLoading: true } })

export const Failed = meta.story({ args: { error: "Could not load the session. Try again." } })

export const Deleted = meta.story({ args: { notFound: true } })
