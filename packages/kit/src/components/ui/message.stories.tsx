import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Avatar, AvatarFallback } from "./avatar"
import { Bubble, BubbleContent } from "./bubble"
import { Message, MessageAvatar, MessageContent, MessageFooter, MessageGroup, MessageHeader } from "./message"

const meta = preview.meta({ component: Message, title: "Primitives/Message", tags: ["autodocs"] })

export const Default = meta.story({
    render: () => (
        <Message>
            <MessageAvatar>
                <Avatar>
                    <AvatarFallback>CC</AvatarFallback>
                </Avatar>
            </MessageAvatar>
            <MessageContent>
                <MessageHeader>Claude Code</MessageHeader>
                <Bubble variant="muted">
                    <BubbleContent>The Safari login handler never calls preventDefault.</BubbleContent>
                </Bubble>
                <MessageFooter>10:42</MessageFooter>
            </MessageContent>
        </Message>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Claude Code")).toBeVisible()
    },
})

export const AlignEnd = meta.story({
    render: () => (
        <Message align="end">
            <MessageContent>
                <MessageHeader className="justify-end">Alex Kim</MessageHeader>
                <Bubble align="end">
                    <BubbleContent>Fix the Safari login.</BubbleContent>
                </Bubble>
            </MessageContent>
        </Message>
    ),
})

export const Group = meta.story({
    render: () => (
        <MessageGroup>
            <Message align="end">
                <MessageContent>
                    <Bubble align="end">
                        <BubbleContent>Does the fix cover iOS too?</BubbleContent>
                    </Bubble>
                </MessageContent>
            </Message>
            <Message>
                <MessageContent>
                    <Bubble variant="muted">
                        <BubbleContent>Yes. The same handler runs on iOS Safari.</BubbleContent>
                    </Bubble>
                </MessageContent>
            </Message>
        </MessageGroup>
    ),
})

export const Dark = meta.story({ ...Default.input, globals: { theme: "dark" } })
