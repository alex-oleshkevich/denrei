import { fn } from "storybook/test"
import { sampleMembers, sampleUser } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { EpicActivity } from "./EpicActivity"
import { sampleEpicActivity, sampleEpicComment, sampleEpicComments } from "./epic-feed-sample"

const LONG_BODY = `${"The retry queue drops a write when the phone goes offline twice in a row. ".repeat(12)}
https://example.com/${"segment/".repeat(25)}`

const meta = preview.meta({
    title: "Blocks/Epics/Epic activity",
    component: EpicActivity,
    args: {
        activity: sampleEpicActivity,
        comments: sampleEpicComments,
        pages: [],
        people: sampleMembers.map(({ user_id, name }) => ({ id: user_id, name, hue: "indigo" as const })),
        currentUserId: sampleUser.user_id,
        canManage: false,
        isLoading: false,
        hasError: false,
        onRetry: fn(),
        onPost: fn(() => Promise.resolve()),
        onDelete: fn(),
    },
    decorators: [
        (Story) => (
            <div className="mx-auto flex w-full max-w-3xl flex-col">
                <Story />
            </div>
        ),
    ],
})

export const Loaded = meta.story({})

export const Empty = meta.story({ args: { activity: [], comments: [] } })

export const Loading = meta.story({ args: { activity: [], comments: [], isLoading: true } })

export const LoadError = meta.story({ args: { activity: [], comments: [], hasError: true } })

export const LongComment = meta.story({
    args: { comments: [sampleEpicComment(4, sampleUser.user_id, LONG_BODY)] },
})

export const ManyComments = meta.story({
    args: {
        comments: Array.from({ length: 500 }, (_, index) => ({
            ...sampleEpicComment(6, sampleUser.user_id, `Retry ${index + 1} passed.`),
            comment_id: `many-${index}`,
        })),
    },
})

export const FormerMember = meta.story({
    args: {
        activity: sampleEpicActivity.map((entry) => ({ ...entry, actor_id: "gone" })),
        comments: [sampleEpicComment(4, "gone", "I leave the retry design with Grace.")],
    },
})

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
