import { FeedEvent } from "@denrei/kit/components/app/activity"
import { Flag } from "lucide-react"
import { fn } from "storybook/test"
import { sampleComments, sampleMembers, sampleUser } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ActivityFeed, type FeedEntry } from "./ActivityFeed"

const activity: FeedEntry[] = [{ activity_id: "a1", created_at: "2026-02-01T09:00:00Z" }]

const meta = preview.meta({
    title: "Blocks/Issues/Activity feed",
    component: ActivityFeed,
    args: {
        activity,
        comments: sampleComments,
        describe: () => (
            <FeedEvent icon={<Flag />} time="Feb 1">
                A line from the caller
            </FeedEvent>
        ),
        people: sampleMembers.map(({ user_id, name }) => ({ id: user_id, name, hue: "indigo" as const })),
        currentUserId: sampleUser.user_id,
        canManage: true,
        onPost: fn(() => Promise.resolve()),
        onDelete: fn(),
        onReact: fn(),
    },
    decorators: [
        (Story) => (
            <div className="@container/panel mx-auto flex w-full max-w-3xl flex-col">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})
export const ReadOnly = meta.story({ args: { isReadOnly: true } })
export const Empty = meta.story({ args: { activity: [], comments: [] } })
export const Flat = meta.story({
    args: {
        isFlat: true,
        onReact: undefined,
        heading: <p className="mb-2 text-fg-secondary text-ui">Content from the caller</p>,
        comments: sampleComments
            .filter((comment) => !comment.parent_id)
            .map((comment) => ({ ...comment, reactions: {} })),
    },
})
