import { delay, HttpResponse, http } from "msw"
import type { WorkspaceMembership } from "@/auth/queries"
import type { IssueChange, IssueData, IssueInput } from "@/features/issues/issues-data"
import { Route } from "@/routes/$workspace/projects.$key.releases.$release_id"
import { mockReleases } from "@/test/release-handlers"
import {
    daysFromToday,
    sampleIssues,
    sampleIssuesFor,
    sampleReleaseDetail,
    sampleReleaseViews,
    sampleUser,
} from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import type { ReleaseDetail } from "./releases-data"
import { LONG_TEXT } from "./releases-sample"

const RELEASES_URL = "/api/workspaces/:slug/projects/:project_id/releases"
const ISSUES_URL = "/api/workspaces/:slug/projects/:project_id/issues"
const STATUSES_URL = "/api/workspaces/:slug/projects/:project_id/release-statuses"

let workspaceNumber = 0

// The data layer caches collections per workspace across stories, so each story gets a workspace of its own.
const releasePage = (release_id = "r1") => {
    workspaceNumber += 1
    const slug = `story-release-${workspaceNumber}`
    const user = { ...sampleUser, workspaces: [{ ...(sampleUser.workspaces[0] as WorkspaceMembership), slug }] }
    return () => <AppAt to={Route.to} params={{ workspace: slug, key: "MOB", release_id }} user={user} />
}

const first = sampleReleaseViews[0] as (typeof sampleReleaseViews)[number]
const outside = { issue_id: "outside", issue_key: "MOB-104", title: "Retry backoff after reconnect", release: "3.3" }
const listed = sampleIssues.slice(0, 6)

function releaseIssues(release_id: string, issues = listed) {
    const included = new Set(issues.map((issue) => issue.issue_id))
    const otherReleaseId = release_id === "r1" ? "r2" : "r1"
    const project = [
        ...issues.map((issue) => ({ ...issue, release_id })),
        ...sampleIssues
            .filter((issue) => !included.has(issue.issue_id))
            .map((issue, index) => ({
                ...issue,
                release_id: index === 0 ? otherReleaseId : null,
            })),
    ]
    return [
        http.get(ISSUES_URL, ({ request }) => {
            const scope = new URL(request.url).searchParams.get("release_id")
            return HttpResponse.json(scope ? project.filter((issue) => issue.release_id === scope) : project)
        }),
        http.patch(`${ISSUES_URL}/:issue_id`, async ({ params, request }) => {
            const issue = project.find((candidate) => candidate.issue_id === params.issue_id)
            if (!issue) return new HttpResponse(null, { status: 404 })
            Object.assign(issue, (await request.json()) as IssueChange)
            return HttpResponse.json(issue)
        }),
        http.post(ISSUES_URL, async ({ request }) => {
            const template = sampleIssues[0]
            if (!template) return new HttpResponse(null, { status: 500 })
            const input = (await request.json()) as IssueInput
            const issue: IssueData = {
                ...template,
                ...input,
                issue_id: crypto.randomUUID(),
                number: Math.max(...project.map(({ number }) => number)) + 1,
                label_ids: [],
                release_id: input.release_id ?? null,
            }
            project.push(issue)
            return HttpResponse.json(issue, { status: 201 })
        }),
    ]
}

const detail: ReleaseDetail = {
    ...sampleReleaseDetail,
    release: {
        ...sampleReleaseDetail.release,
        release_notes: "You can now work offline.\n\n- Edit the last 7 days of issues\n- Faster cold start on Android",
    },
    epics: sampleReleaseDetail.epics.map((epic) => ({ ...epic, outside_open_issues: [outside] })),
    issues: listed.map((issue) => ({ ...issue, issue_key: `MOB-${issue.number}` })),
}

const trashed = {
    ...first,
    release_id: "r9",
    status_id: "planned",
    stage: "planning" as const,
    deleted_at: `${daysFromToday(-2)}T10:00:00Z`,
}

const meta = preview.meta({
    title: "Pages/Releases/Release",
    parameters: screen,
    beforeEach({ msw }) {
        msw.use(...mockReleases([...sampleReleaseViews, trashed], detail), ...releaseIssues("r1"))
    },
})

export const CodeFreeze = meta.story({ render: releasePage() })
export const Planned = meta.story({
    render: releasePage("r2"),
    beforeEach({ msw }) {
        msw.use(...releaseIssues("r2"))
    },
})
export const Released = meta.story({
    render: releasePage("r4"),
    beforeEach({ msw }) {
        msw.use(...releaseIssues("r4"))
    },
})
export const Canceled = meta.story({
    render: releasePage("r5"),
    beforeEach({ msw }) {
        msw.use(...releaseIssues("r5"))
    },
})
export const Trashed = meta.story({ render: releasePage("r9") })
export const NotFound = meta.story({ render: releasePage("missing") })

export const Empty = meta.story({
    render: releasePage("r2"),
    beforeEach({ msw }) {
        msw.use(
            ...mockReleases(sampleReleaseViews, {
                release: { ...sampleReleaseDetail.release, release_notes: "" },
                readiness: null,
                epics: [],
                issues: [],
            }),
            ...releaseIssues("r2", []),
            http.get(`${RELEASES_URL}/:release_id/activity`, () => HttpResponse.json([])),
        )
    },
})

export const LongContent = meta.story({
    render: releasePage(),
    beforeEach({ msw }) {
        msw.use(
            ...mockReleases([{ ...first, version: "2026.12.20-rc.12", name: LONG_TEXT }], {
                ...detail,
                release: { ...detail.release, release_notes: `${LONG_TEXT}. `.repeat(12) },
            }),
            ...releaseIssues(
                "r1",
                sampleIssuesFor(30).map((issue) => ({ ...issue, title: LONG_TEXT })),
            ),
        )
    },
})

export const Loading = meta.story({
    render: releasePage(),
    beforeEach({ msw }) {
        msw.use(http.get(`${RELEASES_URL}/:release_id`, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    render: releasePage(),
    beforeEach({ msw }) {
        msw.use(
            http.get(`${RELEASES_URL}/:release_id`, () =>
                HttpResponse.json({ message: "Server error" }, { status: 500 }),
            ),
        )
    },
})

export const StatusesLoadError = meta.story({
    render: releasePage(),
    beforeEach({ msw }) {
        msw.use(http.get(STATUSES_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

export const Dark = meta.story({ render: releasePage(), globals: { theme: "dark" } })

export const Mobile = meta.story({
    render: releasePage(),
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
