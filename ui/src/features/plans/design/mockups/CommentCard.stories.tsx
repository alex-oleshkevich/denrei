import { fn } from "storybook/test"
import preview from "../../../../../.storybook/preview"
import { CommentCard } from "./CommentCard"
import { queueMockup } from "./mockups-sample"

const [open, , gone, resolved] = queueMockup.comments as Required<typeof queueMockup>["comments"]
if (!open || !gone || !resolved) throw new Error("The sample has too few comments")

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/Comment card",
    component: CommentCard,
    args: {
        mockup: queueMockup,
        comment: open,
        actions: { addComment: fn(), changeComment: fn(), removeComment: fn() },
        isActive: false,
    },
    decorators: [
        (Story) => (
            <div className="max-w-72">
                <Story />
            </div>
        ),
    ],
})

export const Open = meta.story({})

export const Resolved = meta.story({ args: { comment: resolved } })

export const PartIsGone = meta.story({ args: { comment: gone } })

export const LongText = meta.story({
    args: {
        comment: { ...open, body: `${open.body} https://example.com/${"parcel".repeat(30)}\n\n${open.body.repeat(6)}` },
    },
})
