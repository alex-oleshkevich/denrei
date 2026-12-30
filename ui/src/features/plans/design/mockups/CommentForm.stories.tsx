import { fn } from "storybook/test"
import preview from "../../../../../.storybook/preview"
import { CommentForm } from "./CommentForm"

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/Comment form",
    component: CommentForm,
    args: { comment_id: "comment-new", saveLabel: "Comment", onSave: fn(async () => true), onClose: fn() },
    decorators: [
        (Story) => (
            <div className="max-w-72">
                <Story />
            </div>
        ),
    ],
})

export const Empty = meta.story({})

export const Editing = meta.story({ args: { saveLabel: "Save", initialBody: "Say how many actions wait." } })
