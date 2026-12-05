import { Inbox } from "lucide-react"
import preview from "../../../.storybook/preview"
import { EmptyState, ViewHeader } from "./chrome"

const meta = preview.meta({
    component: EmptyState,
    title: "Layout/Chrome",
    tags: ["autodocs"],
    args: {
        icon: <Inbox />,
        title: "Nothing here yet",
        description: "Notifications that need your attention will show up here.",
    },
})

export const Empty = meta.story()

export const Header = meta.story({
    render: (args) => (
        <div className="flex h-[400px] flex-col">
            <ViewHeader title="Inbox" />
            <EmptyState {...args} />
        </div>
    ),
})
