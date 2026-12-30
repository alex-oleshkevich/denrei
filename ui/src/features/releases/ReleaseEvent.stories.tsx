import { sampleMembers, sampleUser } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ReleaseEvent } from "./ReleaseEvent"
import { LONG_TEXT, sampleLink, sampleScopeEvent, sampleScopeIssue, sampleScopeReleases } from "./releases-sample"

const people = sampleMembers.map(({ user_id, name }) => ({ id: user_id, name, hue: "indigo" as const }))

const five = [
    sampleScopeIssue(12, "Update the release checklist"),
    sampleScopeIssue(14, "Fix crash on cold start"),
    sampleScopeIssue(18, "Send the version handshake header"),
    sampleScopeIssue(21, "Show the release banner on the landing page"),
    sampleScopeIssue(23, "Clean up old feature flags", true),
]

const added = (issues: typeof five, data = {}) => sampleScopeEvent("a1", sampleUser.user_id, "added", issues, data)

const meta = preview.meta({
    title: "Blocks/Releases/Release event",
    component: ReleaseEvent,
    args: {
        event: added([sampleScopeIssue(31, "Cache the last seven days")], { from: "r2" }),
        people,
        releases: sampleScopeReleases,
        apps: [{ app_id: "ios", name: "iOS" }],
        linkTo: sampleLink,
    },
    decorators: [
        (Story) => (
            <div className="mx-auto max-w-3xl">
                <Story />
            </div>
        ),
    ],
})

const delivery = (data = {}) => ({
    activity_id: "d1",
    release_id: "r1",
    actor_id: sampleUser.user_id,
    kind: "release.delivery_changed",
    data: {
        app_id: "ios",
        version: "3.2",
        to: "In review",
        category: "active",
        url: "https://ci.example.com/42",
        ...data,
    },
    created_at: "2026-02-01T10:00:00Z",
})

export const Single = meta.story({})
export const GroupClosed = meta.story({ args: { event: added(five) } })
export const GroupOpen = meta.story({ args: { event: added(five), defaultOpen: true } })
export const Removed = meta.story({
    args: { event: sampleScopeEvent("a2", sampleUser.user_id, "removed", five, { to: "r2" }), defaultOpen: true },
})
export const LateFix = meta.story({
    args: { event: added(five.slice(1, 2), { late: true, reason: "Crash on start in production." }) },
})
export const LateFixWithSubIssues = meta.story({
    args: { event: added(five, { late: true, reason: LONG_TEXT }), defaultOpen: true },
})
export const LateFixWithoutReason = meta.story({ args: { event: added(five.slice(1, 2), { late: true }) } })
export const TrashedIssue = meta.story({ args: { event: added(five.slice(4)) } })
export const DeletedIssue = meta.story({
    args: { event: { ...added(five.slice(0, 2)), issues: five.slice(0, 1) }, defaultOpen: true },
})
export const MoreThanAHundredIssues = meta.story({
    args: {
        event: added(
            Array.from({ length: 100 }, (_, index) => sampleScopeIssue(index + 1, "Move the cache")),
            { count: 130 },
        ),
        defaultOpen: true,
    },
})
export const LongTitles = meta.story({
    args: { event: added([sampleScopeIssue(1, LONG_TEXT), sampleScopeIssue(2, LONG_TEXT)]), defaultOpen: true },
})
export const Delivery = meta.story({ args: { event: delivery() } })
export const DeliveryFailed = meta.story({ args: { event: delivery({ to: "Rejected", category: "failed" }) } })
export const DeliveryOfADeletedApp = meta.story({ args: { event: delivery({ app_id: "gone", url: null }) } })
export const Dark = meta.story({ globals: { theme: "dark" }, args: { event: added(five), defaultOpen: true } })
