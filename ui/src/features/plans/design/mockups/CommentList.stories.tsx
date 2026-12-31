import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../../../.storybook/preview"
import { CommentList, type CommentListProps } from "./CommentList"
import { bannerMockup, queueMockup } from "./mockups-sample"

function StatefulList(props: CommentListProps) {
    const [activeId, setActiveId] = useState(props.activeId)
    return <CommentList {...props} activeId={activeId} onActiveChange={setActiveId} />
}

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/Comment list",
    component: CommentList,
    args: {
        mockup: queueMockup,
        actions: { addComment: fn(), changeComment: fn(), removeComment: fn() },
        activeId: undefined,
        onActiveChange: fn(),
    },
    render: (args) => (
        <div className="max-w-80">
            <StatefulList {...args} />
        </div>
    ),
})

export const Default = meta.story({})

export const Active = meta.story({ args: { activeId: "comment-count" } })

export const Empty = meta.story({ args: { mockup: bannerMockup } })
