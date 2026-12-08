import { CircleDot, Pencil } from "lucide-react"
import { useState } from "react"
import { expect, fn, waitFor, within } from "storybook/test"
import preview from "../../../.storybook/preview"
import { CommentCard, CommentReply, FeedEvent, type Reaction, ReactionBar } from "./activity"
import { Person, type PersonData } from "./people"

const ada: PersonData = { name: "Ada Lovelace", hue: "indigo" }
const grace: PersonData = { name: "Grace Hopper", hue: "indigo" }

const replyDelete = fn()
const choices = ["👍", "❤️", "🎉", "👀"]

const othersThumbsUp: Reaction[] = [{ emoji: "👍", names: "Grace, Alan", mine: false }]

const mixedReactions: Reaction[] = [
    { emoji: "👍", names: "Ada, Grace, Alan", mine: true },
    { emoji: "🎉", names: "Grace", mine: false },
    { emoji: "👀", names: "Alan", mine: false },
]

const longName = "Maximilian Alexander Featherstonehaugh-Cholmondeley the Third"

const longBody = (
    <>
        <p>
            The token refresh races the logout request when both fire within the same tick, so the session comes back
            after the user has signed out. It reproduces on slow networks and on every device with a suspended tab that
            wakes up after the access token has expired.
        </p>
        <p>
            Trace:
            https://logs.example.com/traces/0f9c2a7be41d4c8f9a1e2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f7081?range=24h
        </p>
    </>
)

const replies = (
    <>
        <CommentReply
            person={grace}
            name={grace.name}
            time="12m"
            body={<p>I can reproduce it on a throttled 3G profile.</p>}
        />
        <CommentReply
            person={ada}
            name={ada.name}
            time="4m"
            body={<p>Good, then the fix goes into the refresh lock.</p>}
        />
    </>
)

/** Feed lines and comment cards. The body is any node: the app passes its rendered rich text. */
const meta = preview.meta({
    title: "Components/Activity",
    tags: ["autodocs"],
    component: CommentCard,
    args: {
        person: ada,
        name: ada.name,
        time: "2h",
        timeTitle: "7 December 2026, 10:42",
        body: <p>The refresh token expires before the access token on Android.</p>,
        reactions: [],
        choices,
        onReact: fn(),
        onDelete: fn(),
    },
    decorators: [
        (Story) => (
            <div className="max-w-xl">
                <Story />
            </div>
        ),
    ],
})

/** No reactions and no replies: the reaction row is absent. */
export const Empty = meta.story({
    play: async ({ canvasElement }) => {
        await expect(canvasElement.querySelector("[aria-pressed]")).toBeNull()
    },
})

export const WithReactions = meta.story({ args: { reactions: mixedReactions } })

export const WithReactionsDark = meta.story({ ...WithReactions.input, globals: { theme: "dark" } })

export const WithReplies = meta.story({ args: { children: replies } })

/** A long name and an unbroken link wrap inside the card instead of overflowing it. */
export const LongContent = meta.story({
    args: { person: { name: longName, hue: "indigo" }, name: longName, body: longBody },
    play: async ({ canvasElement }) => {
        const card = canvasElement.querySelector(".group\\/comment")
        await expect(card?.scrollWidth).toBe(card?.clientWidth)
    },
})

/** The app passes a neutral name; the avatar is a placeholder. */
export const DeletedAuthor = meta.story({
    args: {
        person: undefined,
        name: "Deleted user",
        children: <CommentReply name="Deleted user" time="1h" body={<p>Closing this as a duplicate.</p>} />,
    },
    play: async ({ canvas }) => {
        await expect(canvas.getAllByText("Deleted user")).toHaveLength(2)
    },
})

export const DeletedAuthorDark = meta.story({ ...DeletedAuthor.input, globals: { theme: "dark" } })

/** Only the author and admins get the "…" menu. */
export const NotDeletable = meta.story({
    args: { onDelete: undefined },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("button", { name: "Comment actions" })).toBeNull()
    },
})

export const DeleteComment = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Comment actions" }))
        await userEvent.click(await within(document.body).findByRole("menuitem", { name: "Delete comment" }))
        await expect(args.onDelete).toHaveBeenCalled()
    },
})

export const DeleteReply = meta.story({
    args: {
        children: (
            <CommentReply
                name="Grace Hopper"
                time="4m"
                body={<p>Good, then the fix goes into the lock.</p>}
                onDelete={replyDelete}
            />
        ),
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Reply actions" }))
        await userEvent.click(await within(document.body).findByRole("menuitem", { name: "Delete reply" }))
        await expect(replyDelete).toHaveBeenCalled()
    },
})

function toggle(reactions: readonly Reaction[], emoji: string): Reaction[] {
    const found = reactions.find((reaction) => reaction.emoji === emoji)
    if (!found) return [...reactions, { emoji, names: "Ada", mine: true }]

    return reactions.map((reaction) => (reaction === found ? { ...found, mine: !found.mine } : reaction))
}

export const ReactWithKeyboard = meta.story({
    render: function Render(args) {
        const [reactions, setReactions] = useState(othersThumbsUp)
        return (
            <CommentCard
                {...args}
                reactions={reactions}
                onReact={(emoji) => setReactions((list) => toggle(list, emoji))}
            />
        )
    },
    play: async ({ canvas, userEvent }) => {
        const addReaction = canvas.getByRole("button", { name: "Add reaction" })
        await userEvent.tab()
        await expect(addReaction).toHaveFocus()

        await userEvent.keyboard("{Enter}")
        const thumbsUp = await within(document.body).findByRole("menuitem", { name: "React 👍" })
        await waitFor(() => expect(thumbsUp).toHaveFocus())
        await userEvent.keyboard("{Enter}")
        await waitFor(() => expect(canvas.getByRole("button", { name: "👍 Grace, Alan", pressed: true })).toBeVisible())
        await waitFor(() => expect(addReaction).toHaveFocus())

        await userEvent.tab()
        await userEvent.tab()
        await expect(canvas.getByRole("button", { name: "👍 Grace, Alan" })).toHaveFocus()
        await userEvent.keyboard("{Enter}")
        await waitFor(() =>
            expect(canvas.getByRole("button", { name: "👍 Grace, Alan", pressed: false })).toBeVisible(),
        )
    },
})

/** Pills alone: the viewer's own reaction is pressed, the others are not. */
export const Reactions = meta.story({
    render: () => <ReactionBar reactions={mixedReactions} onToggle={fn()} />,
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "👍 Ada, Grace, Alan" })).toHaveAttribute(
            "aria-pressed",
            "true",
        )
        await expect(canvas.getByRole("button", { name: "👀 Alan" })).toHaveAttribute("aria-pressed", "false")
    },
})

export const Feed = meta.story({
    render: (args) => (
        <div className="flex flex-col">
            <FeedEvent icon={<Person person={ada} size={16} />} time="3h">
                Ada Lovelace created the issue
            </FeedEvent>
            <FeedEvent icon={<CircleDot />} time="2h">
                Grace Hopper moved to In Progress
            </FeedEvent>
            <CommentCard {...args} reactions={mixedReactions}>
                {replies}
            </CommentCard>
            <FeedEvent icon={<Pencil />} time="1h">
                {longName} renamed the issue to “Refresh token races logout on resume after a long suspension”
            </FeedEvent>
        </div>
    ),
})

export const FeedDark = meta.story({ ...Feed.input, globals: { theme: "dark" } })
