import { fn } from "storybook/test"
import { sampleMembers, sampleUser } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ReleaseActivityFeed } from "./ReleaseActivityFeed"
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

const meta = preview.meta({
    title: "Blocks/Releases/Release activity",
    component: ReleaseActivityFeed,
    args: { activity, people, releases: sampleScopeReleases, linkTo: sampleLink, onRetry: fn() },
})

export const Default = meta.story({})
export const ScopeChanges = meta.story({ args: { activity: scopeActivity } })
export const Empty = meta.story({ args: { activity: [] } })
export const Loading = meta.story({ args: { activity: [], isLoading: true } })
export const ErrorState = meta.story({ name: "Error", args: { activity: [], error: "Request failed (500)" } })
export const LongContent = meta.story({
    args: { activity: [event("long", "release.changed", { field: "name", from: null, to: LONG_TEXT })] },
})
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
