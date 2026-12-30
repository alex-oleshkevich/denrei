import { fn } from "storybook/test"
import { sampleMembers, sampleUser } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ReleaseFeed } from "./ReleaseFeed"
import { LONG_TEXT, sampleLink, sampleScopeEvent, sampleScopeIssue, sampleScopeReleases } from "./releases-sample"

const people = sampleMembers.map(({ user_id, name }) => ({ id: user_id, name, hue: "indigo" as const }))

const event = (activity_id: string, kind: string, data: Record<string, unknown> = {}) => ({
    activity_id,
    release_id: "r1",
    actor_id: sampleUser.user_id,
    kind,
    data,
    created_at: "2026-02-01T10:00:00Z",
})

const activity = [
    event("a1", "release.created"),
    event("a2", "release.changed", { field: "version", from: "3.1.2", to: "3.2" }),
    event("a3", "release.changed", { field: "name", from: null, to: "December" }),
    event("a4", "release.changed", { field: "target_date", from: null, to: "2026-12-30" }),
    event("a5", "release.changed", { field: "apps", from: [], to: [] }),
    event("a6", "release.changed", { field: "stage", from: "planned", to: "in_progress" }),
    event("a7", "release.notes_updated", { field: "release_notes" }),
    event("a8", "release.released", { released_on: "2026-12-21" }),
    event("a9", "release.changed", { field: "stage", from: "released", to: "in_progress" }),
    event("a10", "release.changed", {
        field: "status",
        from: { name: "Code freeze", category: "stabilizing" },
        to: { name: "Staging", category: "stabilizing" },
    }),
]

const addedAlone = (index: number) =>
    sampleScopeEvent(
        `s${index}`,
        sampleUser.user_id,
        "added",
        [sampleScopeIssue(index, "Fix crash on cold start")],
        {},
        `2026-02-01T10:0${index}:00Z`,
    )

const scopeActivity = [
    event("a1", "release.created"),
    ...[1, 2, 3, 4, 5].map(addedAlone),
    sampleScopeEvent("s6", sampleUser.user_id, "removed", [sampleScopeIssue(2, "Fix cold start")], { to: "r2" }),
    addedAlone(7),
    sampleScopeEvent(
        "s8",
        sampleUser.user_id,
        "removed",
        [sampleScopeIssue(3, "Fix cold start"), sampleScopeIssue(4, "Retry backoff")],
        { to: "r2", cause: "release" },
    ),
    sampleScopeEvent("s9", sampleUser.user_id, "added", [sampleScopeIssue(5, "Cache attachments")], {
        from: "r4",
        cause: "release",
    }),
]

const comment = (comment_id: string, body: string, created_at: string, parent_id: string | null = null) => ({
    comment_id,
    issue_id: null,
    release_id: "r1",
    parent_id,
    author_id: sampleUser.user_id,
    body,
    reactions: { "👀": [sampleUser.user_id] },
    files: [],
    created_at,
})

const comments = [
    comment("c1", "Can we ship the Android fix without a new store review?", "2026-02-01T10:30:00Z"),
    comment("c2", "No, I submit a new build today.", "2026-02-01T11:00:00Z", "c1"),
]

const delivery = (activity_id: string, to: string, category: string) =>
    event(activity_id, "release.delivery_changed", {
        app_id: "ios",
        version: "3.2",
        to,
        category,
        url: "https://ci.example.com/42",
    })

const meta = preview.meta({
    title: "Blocks/Releases/Release activity",
    component: ReleaseFeed,
    args: {
        activity,
        comments,
        people,
        releases: sampleScopeReleases,
        apps: [{ app_id: "ios", name: "iOS" }],
        linkTo: sampleLink,
        isLoading: false,
        hasError: false,
        onRetry: fn(),
        upload: fn(() => Promise.resolve({ file_id: "file" })),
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
export const ScopeChanges = meta.story({ args: { activity: scopeActivity, comments: [] } })
export const GroupedLine = meta.story({
    args: { activity: [event("a1", "release.created"), ...[1, 2, 3, 4, 5].map(addedAlone)], comments: [] },
})
export const LateFix = meta.story({
    args: {
        activity: [
            sampleScopeEvent("late", sampleUser.user_id, "added", [sampleScopeIssue(44, "Payments fail")], {
                late: true,
                reason: "Every purchase on Android 15 fails in staging.",
            }),
        ],
    },
})
export const FailedDelivery = meta.story({
    args: { activity: [delivery("d1", "In review", "active"), delivery("d2", "Rejected", "failed")] },
})
export const Trashed = meta.story({ args: { isReadOnly: true } })
export const Empty = meta.story({ args: { activity: [], comments: [] } })
export const Loading = meta.story({ args: { activity: [], comments: [], isLoading: true } })
export const Failed = meta.story({ args: { activity: [], comments: [], hasError: true } })
export const LongContent = meta.story({
    args: {
        activity: [event("long", "release.changed", { field: "name", from: null, to: LONG_TEXT })],
        comments: [comment("long", `${"Unbroken".repeat(40)} ${LONG_TEXT}`, "2026-02-01T12:00:00Z")],
    },
})
