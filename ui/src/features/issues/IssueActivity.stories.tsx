import { ReferenceChip } from "@denrei/editor"
import { useState } from "react"
import { fn } from "storybook/test"
import {
    sampleActivity,
    sampleApps,
    sampleComments,
    sampleEpics,
    sampleLabels,
    sampleMembers,
    sampleReleaseViews,
    sampleStatuses,
    sampleUser,
} from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueActivity } from "./IssueActivity"
import type { ActivityData, CommentData } from "./issue-feed-data"

const people = sampleMembers.map((member) => ({
    id: member.user_id,
    name: member.name,
    email: member.email,
    hue: "indigo" as const,
}))
const graceComment = sampleComments[0] as CommentData
const ownComment = sampleComments[1] as CommentData
const alan = people[2]?.id ?? ""

const pullRequestLine = (kind: string, login: string, title: string, created_at: string): ActivityData => ({
    activity_id: `${kind}:${login}:${created_at}`,
    issue_id: sampleActivity[0]?.issue_id ?? "",
    actor_id: "github-service-account",
    kind,
    data: { login, path: "acme/api", number: 88, title, event_key: created_at },
    created_at,
})
const pullRequestLines = [
    pullRequestLine("pull_request.opened", "octocat", "Retry webhooks", "2026-02-04T09:00:00Z"),
    pullRequestLine("pull_request.approved", "hubot", "Retry webhooks", "2026-02-04T11:00:00Z"),
    pullRequestLine("pull_request.merged", "octocat", "Retry webhooks", "2026-02-04T12:00:00Z"),
    pullRequestLine("pull_request.ci_failed", "GitHub", "Retry webhooks", "2026-02-04T10:00:00Z"),
    {
        activity_id: "closed-on-merge",
        issue_id: sampleActivity[0]?.issue_id ?? "",
        actor_id: "github-service-account",
        actor_name: "GitHub",
        kind: "issue.changed",
        data: { field: "status_id", to: sampleStatuses.find((status) => status.category === "completed")?.status_id },
        created_at: "2026-02-04T12:00:01Z",
    },
    pullRequestLine("pull_request.closed", "octocat", "Retry webhooks", "2026-02-05T08:00:00Z"),
    pullRequestLine(
        "pull_request.opened",
        "a-very-long-github-login-of-39-chars-xy",
        `Retry webhooks with backoff ${"and keep the delivery order across restarts ".repeat(20)}`,
        "2026-02-06T08:00:00Z",
    ),
]
const mobile = { value: "mobile1", isRotated: false }

const meta = preview.meta({
    title: "Blocks/Issues/Activity",
    component: IssueActivity,
    args: {
        comments: sampleComments,
        activity: sampleActivity,
        people,
        statuses: sampleStatuses,
        labels: sampleLabels,
        releases: sampleReleaseViews,
        apps: sampleApps,
        epics: sampleEpics,
        currentUserId: sampleUser.user_id,
        renderReference: ({ id }) => (
            <ReferenceChip label={people.find((person) => person.id === id)?.name ?? "Unknown"} person />
        ),
        canManage: true,
        upload: fn(() => Promise.resolve({ file_id: "file" })),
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
})

export const Empty = meta.story({
    args: { comments: [], activity: [] },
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
})

export const DeleteAsksFirst = meta.story({})

export const OnlyAuthorDeletes = meta.story({
    args: { canManage: false },
})

export const DeleteReplyAsksFirst = meta.story({})

// GIVEN a comment thread
// WHEN a reply is typed and sent
// THEN it posts with the parent id and no files, and the composer closes
export const ReplyPostsWithParent = meta.story({})

// GIVEN a comment with an image and a file
// THEN the thumbnail and the file row show under the body
export const WithAttachments = meta.story({
    args: {
        comments: [
            {
                ...graceComment,
                files: [
                    { file_id: "f1", name: "before.png", mime: "image/png", size: 1200 },
                    { file_id: "f2", name: "trace.log", mime: "text/plain", size: 5400 },
                ],
            },
        ],
        activity: [],
        resolveFile: (file_id: string) =>
            Promise.resolve({ url: "https://example.com/before.png", name: file_id, mime: "image/png", size: 1 }),
    },
})

export const PullRequests = meta.story({
    args: { comments: [], activity: [...sampleActivity, ...pullRequestLines] },
})

export const PullRequestsDark = meta.story({ ...PullRequests.input, globals: { theme: "dark" } })

export const PullRequestsMobile = meta.story({ ...PullRequests.input, globals: { viewport: mobile } })

export const PullRequestsMobileDark = meta.story({
    ...PullRequests.input,
    globals: { theme: "dark", viewport: mobile },
})

const blockedMerge = pullRequestLine(
    "pull_request.merged",
    "a-very-long-github-login-of-39-chars-xy",
    `Retry webhooks for ${"DeliveryDeduplication".repeat(12)}`,
    "2026-02-04T12:00:00Z",
)
export const MergeBlockedByCriteria = meta.story({
    args: { comments: [], activity: [{ ...blockedMerge, data: { ...blockedMerge.data, blocked_by_criteria: true } }] },
    globals: { viewport: mobile },
})

const changeLine = (field: string, to: string | string[] | null, created_at: string): ActivityData => ({
    activity_id: created_at,
    issue_id: sampleActivity[0]?.issue_id ?? "",
    actor_id: sampleUser.user_id,
    kind: "issue.changed",
    data: { field, to },
    created_at,
})

export const ReleaseAndAppLines = meta.story({
    args: {
        comments: [],
        activity: [
            changeLine("release_id", "r1", "2026-02-07T08:00:00Z"),
            changeLine(
                "app_ids",
                sampleApps.slice(0, 2).map((app) => app.app_id),
                "2026-02-07T09:00:00Z",
            ),
            changeLine("app_ids", [], "2026-02-07T10:00:00Z"),
            changeLine("release_id", null, "2026-02-07T11:00:00Z"),
            changeLine("release_id", "trashed-release", "2026-02-07T12:00:00Z"),
        ],
    },
})

export const PerfTyping = meta.story({
    tags: ["perf", "!dev"],
})
