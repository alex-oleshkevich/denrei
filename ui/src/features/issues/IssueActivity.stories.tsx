import { ReferenceChip } from "@denrei/editor"
import { INTERACTION_BUDGET_MS, p95ToFrameReady } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import {
    sampleActivity,
    sampleComments,
    sampleLabels,
    sampleMembers,
    sampleStatuses,
    sampleUser,
} from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueActivity } from "./IssueActivity"
import type { CommentData } from "./issue-feed-data"

const people = sampleMembers.map((member) => ({
    id: member.user_id,
    name: member.name,
    email: member.email,
    hue: "indigo" as const,
}))
const graceComment = sampleComments[0] as CommentData
const ownComment = sampleComments[1] as CommentData
const alan = people[2]?.id ?? ""

const meta = preview.meta({
    title: "Blocks/Issues/Activity",
    component: IssueActivity,
    args: {
        comments: sampleComments,
        activity: sampleActivity,
        people,
        statuses: sampleStatuses,
        labels: sampleLabels,
        currentUserId: sampleUser.user_id,
        renderReference: ({ id }) => (
            <ReferenceChip label={people.find((person) => person.id === id)?.name ?? "Unknown"} person />
        ),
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

// GIVEN an issue with events and comments
// WHEN the page opens
// THEN entries interleave by time and the oldest is first
export const Interleaved = meta.story({
    args: { comments: [...sampleComments].reverse(), activity: [...sampleActivity].reverse() },
    play: async ({ canvas }) => {
        const feed = (await canvas.findByRole("region", { name: "Activity" })).textContent ?? ""
        const order = ["created the issue", "I can reproduce", "moved to Todo", "Fixed in the next release"]
        await expect(order.map((text) => feed.indexOf(text))).toEqual(
            order.map((text) => feed.indexOf(text)).sort((a, b) => a - b),
        )
        await expect(order.every((text) => feed.includes(text))).toBe(true)
        await expect(canvas.getByText("Thanks, closing the loop.")).toBeVisible()
    },
})

export const Empty = meta.story({
    args: { comments: [], activity: [] },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("textbox", { name: "Comment" })).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled()
    },
})

export const LongContent = meta.story({
    args: {
        comments: [
            {
                ...ownComment,
                body: `${"Unbroken".repeat(40)} and then a long sentence that keeps going and going to check that the card wraps instead of overflowing.`,
            },
        ],
        activity: [],
    },
})

// GIVEN a reaction chip
// WHEN clicked
// THEN it toggles pressed state and the request goes out; no number is rendered
export const ReactionToggles = meta.story({
    render: function Render(args) {
        const [comments, setComments] = useState(args.comments)
        return (
            <IssueActivity
                {...args}
                comments={comments}
                onReact={(commentId, emoji, isReacting) => {
                    args.onReact(commentId, emoji, isReacting)
                    setComments((list) =>
                        list.map((comment) =>
                            comment.comment_id === commentId
                                ? {
                                      ...comment,
                                      reactions: { [emoji]: isReacting ? [alan, sampleUser.user_id] : [alan] },
                                  }
                                : comment,
                        ),
                    )
                }}
            />
        )
    },
    play: async ({ args, canvas, userEvent }) => {
        const chip = await canvas.findByRole("button", { name: /^👍 / })
        await expect(chip).toHaveAttribute("aria-pressed", "true")
        await expect(chip).toHaveAccessibleName("👍 Alan Turing, Sample User")
        await expect(chip.textContent).toBe("👍")

        await userEvent.click(chip)
        await expect(args.onReact).toHaveBeenCalledWith(graceComment.comment_id, "👍", false)
        await waitFor(() => expect(chip).toHaveAttribute("aria-pressed", "false"))
        await expect(chip.textContent).toBe("👍")
    },
})

export const DeleteAsksFirst = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        const menus = await canvas.findAllByRole("button", { name: "Comment actions" })
        await userEvent.click(menus[1] as HTMLElement)
        await userEvent.click(await screen.findByRole("menuitem", { name: "Delete comment" }))
        await userEvent.click(await screen.findByRole("button", { name: "Delete" }))
        await expect(args.onDelete).toHaveBeenCalledWith(ownComment.comment_id)
    },
})

export const OnlyAuthorDeletes = meta.story({
    args: { canManage: false },
    play: async ({ canvas }) => {
        await expect(await canvas.findAllByRole("button", { name: "Comment actions" })).toHaveLength(1)
    },
})

export const PerfTyping = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const editor = await canvas.findByRole("textbox", { name: "Comment" })
        editor.focus()
        const p95 = await p95ToFrameReady({ run: () => document.execCommand("insertText", false, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
