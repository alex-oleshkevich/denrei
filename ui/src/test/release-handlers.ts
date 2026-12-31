import { localToday } from "@denrei/kit/lib/dates"
import { HttpResponse, http } from "msw"
import type { AppVersionView, AppView, SetVersionInput } from "@/features/apps"
import type { ReleaseChange, ReleaseDetail, ReleaseInput, ReleaseView } from "@/features/releases"
import {
    daysFromToday,
    sampleApps,
    sampleAppVersions,
    sampleDeliveryStatuses,
    sampleReleaseActivity,
    sampleReleaseDetail,
    sampleReleaseStatuses,
    sampleReleaseViews,
    sampleUser,
} from "./sample-data"

const APPS_PATH = "/api/workspaces/:slug/projects/:project_id/apps"
const RELEASES_PATH = "/api/workspaces/:slug/projects/:project_id/releases"
const STATUSES_PATH = "/api/workspaces/:slug/projects/:project_id/release-statuses"
const MAX_STATUS_NAME = 32
const CREATED = 201
const NO_CONTENT = 204
const NOT_FOUND = 404
const UNPROCESSABLE = 422

const invalid = (field: string, message: string) =>
    HttpResponse.json({ message, errors: { [field]: [message] } }, { status: UNPROCESSABLE })

const pendingApp = (app_id: string, version: string) => ({
    app_id,
    version,
    delivery_status_id: `${app_id}-0`,
    delivery_category: "pending" as const,
    delivery_url: null,
    delivered_at: null,
})

const isTaken = (apps: readonly AppView[], name: string) =>
    apps.some((app) => app.name.toLowerCase() === name.toLowerCase())

export function mockApps(initial: readonly AppView[] = sampleApps, history = sampleAppVersions) {
    let apps = [...initial]
    const versions: Record<string, AppVersionView[]> = { ...history }
    const save = (saved: AppView) => {
        apps = [...apps.filter((app) => app.app_id !== saved.app_id), saved]
        return saved
    }
    const find = (app_id: unknown) => apps.find((app) => app.app_id === app_id)

    return [
        http.get(APPS_PATH, ({ params }) =>
            HttpResponse.json(apps.filter((app) => app.project_id === params.project_id)),
        ),
        http.post(APPS_PATH, async ({ request, params }) => {
            const { name } = (await request.json()) as { name: string }
            if (isTaken(apps, name)) return invalid("name", "An app with this name already exists.")
            const now = new Date().toISOString()
            const app: AppView = {
                app_id: crypto.randomUUID(),
                project_id: String(params.project_id),
                name,
                live_version: null,
                live_released_on: null,
                created_at: now,
                updated_at: now,
            }
            return HttpResponse.json(save(app), { status: CREATED })
        }),
        http.patch(`${APPS_PATH}/:app_id`, async ({ request, params }) => {
            const { name } = (await request.json()) as { name: string }
            const app = find(params.app_id)
            if (!app) return new HttpResponse(null, { status: NOT_FOUND })
            if (
                isTaken(
                    apps.filter((other) => other !== app),
                    name,
                )
            )
                return invalid("name", "An app with this name already exists.")
            return HttpResponse.json(save({ ...app, name }))
        }),
        http.get(`${APPS_PATH}/:app_id/delivery-statuses`, ({ params }) => {
            const app_id = String(params.app_id)
            const isStoreApp = /iOS|Android/.test(find(app_id)?.name ?? "")
            return HttpResponse.json(sampleDeliveryStatuses(app_id, isStoreApp ? "store" : "web"))
        }),
        http.get(`${APPS_PATH}/:app_id/versions`, ({ params }) =>
            HttpResponse.json(versions[String(params.app_id)] ?? []),
        ),
        http.post(`${APPS_PATH}/:app_id/versions`, async ({ request, params }) => {
            const { version, released_on = localToday() } = (await request.json()) as Partial<SetVersionInput> &
                Pick<SetVersionInput, "version">
            const app = find(params.app_id)
            if (!app) return new HttpResponse(null, { status: NOT_FOUND })
            if (released_on > daysFromToday(1))
                return invalid("released_on", "The release date can be at most one day after today.")
            const row = {
                app_version_id: crypto.randomUUID(),
                version,
                released_on,
                release: null,
                actor_id: sampleUser.user_id,
                on_behalf_of: null,
                created_at: new Date().toISOString(),
            }
            versions[app.app_id] = [row, ...(versions[app.app_id] ?? [])]
            return HttpResponse.json(save({ ...app, live_version: version, live_released_on: released_on }))
        }),
    ]
}

export function mockReleases(
    initial: readonly ReleaseView[] = sampleReleaseViews,
    sample: ReleaseDetail = sampleReleaseDetail,
) {
    let releases = [...initial]
    let statuses = [...sampleReleaseStatuses]
    const nameProblem = (name: string, status_id?: string) => {
        if (name.length > MAX_STATUS_NAME) return "The name may not be greater than 32 characters."
        const isUsed = statuses.some(
            (status) => status.status_id !== status_id && status.name.toLowerCase() === name.toLowerCase(),
        )
        return isUsed ? "A release status with this name already exists." : undefined
    }
    const save = (saved: ReleaseView) => {
        releases = [...releases.filter((release) => release.release_id !== saved.release_id), saved]
        return saved
    }
    const find = (release_id: unknown) => releases.find((release) => release.release_id === release_id)
    const detail = (release: ReleaseView): ReleaseDetail => {
        const isOpen = release.stage === "planning" || release.stage === "stabilizing"
        return {
            release: { release_notes: sample.release.release_notes, ...release },
            readiness: isOpen && !release.deleted_at ? sample.readiness : null,
            epics: release.deleted_at ? [] : sample.epics,
            issues: release.deleted_at ? [] : sample.issues,
        }
    }
    const change = (release_id: unknown, patch: Partial<ReleaseView>) => {
        const release = find(release_id)
        if (!release) return new HttpResponse(null, { status: NOT_FOUND })
        return HttpResponse.json({ ...detail(save({ ...release, ...patch })), version_hint: null })
    }

    return [
        http.get(STATUSES_PATH, ({ params }) =>
            HttpResponse.json(statuses.filter((status) => status.project_id === params.project_id)),
        ),
        http.post(STATUSES_PATH, async ({ request, params }) => {
            const input = (await request.json()) as { name: string; category: "planning" | "stabilizing" }
            const problem = nameProblem(input.name)
            if (problem) return invalid("name", problem)
            const status = {
                ...input,
                status_id: crypto.randomUUID(),
                project_id: String(params.project_id),
                sort_order: statuses.filter((other) => other.category === input.category).length + 1,
            }
            statuses = [...statuses, status]
            return HttpResponse.json(status, { status: CREATED })
        }),
        http.patch(`${STATUSES_PATH}/:status_id`, async ({ request, params }) => {
            const { name, position } = (await request.json()) as { name?: string; position?: number }
            const status = statuses.find((candidate) => candidate.status_id === params.status_id)
            if (!status) return new HttpResponse(null, { status: NOT_FOUND })
            if (name !== undefined) {
                const problem = nameProblem(name, status.status_id)
                if (problem) return invalid("name", problem)
                statuses = statuses.map((other) => (other === status ? { ...other, name } : other))
            }
            if (position !== undefined) {
                const group = statuses
                    .filter((other) => other.category === status.category && other !== status)
                    .sort((a, b) => a.sort_order - b.sort_order)
                group.splice(position, 0, status)
                const order = new Map(group.map((other, index) => [other.status_id, index + 1]))
                statuses = statuses.map((other) => ({
                    ...other,
                    sort_order: order.get(other.status_id) ?? other.sort_order,
                }))
            }
            return HttpResponse.json(statuses.find((other) => other.status_id === status.status_id))
        }),
        http.delete(`${STATUSES_PATH}/:status_id`, async ({ request, params }) => {
            const { move_to } = (await request.json()) as { move_to?: string }
            const status_id = String(params.status_id)
            if (!move_to && releases.some((release) => release.status_id === status_id))
                return invalid("move_to", "Releases use this status. Choose a status to move them to.")
            releases = releases.map((release) =>
                release.status_id === status_id && move_to ? { ...release, status_id: move_to } : release,
            )
            statuses = statuses.filter((status) => status.status_id !== status_id)
            return new HttpResponse(null, { status: NO_CONTENT })
        }),
        http.get(RELEASES_PATH, ({ request, params }) => {
            const isTrash = new URL(request.url).searchParams.get("trashed") === "only"
            return HttpResponse.json(
                releases.filter(
                    (release) => release.project_id === params.project_id && Boolean(release.deleted_at) === isTrash,
                ),
            )
        }),
        http.get(`${RELEASES_PATH}/suggestion`, () =>
            HttpResponse.json({
                version: "3.4",
                apps: sampleApps.map(({ app_id }) => ({ app_id, version: "3.4" })),
            }),
        ),
        http.get(`${RELEASES_PATH}/:release_id`, ({ params }) => {
            const release = find(params.release_id)
            return release ? HttpResponse.json(detail(release)) : new HttpResponse(null, { status: NOT_FOUND })
        }),
        http.get(`${RELEASES_PATH}/:release_id/comments`, () => HttpResponse.json([])),
        http.get(`${RELEASES_PATH}/:release_id/activity`, () => HttpResponse.json(sampleReleaseActivity)),
        http.post(RELEASES_PATH, async ({ request, params }) => {
            const { apps = [], version = "3.4", ...input } = (await request.json()) as ReleaseInput
            const now = new Date().toISOString()
            const release = save({
                release_id: crypto.randomUUID(),
                project_id: String(params.project_id),
                version,
                name: input.name ?? null,
                status_id: "planned",
                stage: "planning",
                status: sampleReleaseViews[1]?.status as ReleaseView["status"],
                target_date: input.target_date ?? null,
                released_on: null,
                apps: apps.map((app) => pendingApp(app.app_id, app.version ?? version)),
                counted_issues: 0,
                completed_issues: 0,
                created_at: now,
                updated_at: now,
                deleted_at: null,
            })
            return HttpResponse.json({ ...detail(release), version_hint: null }, { status: CREATED })
        }),
        http.patch(`${RELEASES_PATH}/:release_id`, async ({ request, params }) => {
            const { apps, ...input } = (await request.json()) as ReleaseChange
            const version = input.version ?? find(params.release_id)?.version ?? ""
            const status = statuses.find((candidate) => candidate.status_id === input.status_id)
            return change(params.release_id, {
                ...input,
                ...(status && { stage: status.category }),
                ...(apps && { apps: apps.map((app) => pendingApp(app.app_id, app.version ?? version)) }),
            })
        }),
        http.patch(`${RELEASES_PATH}/:release_id/apps/:app_id/delivery`, async ({ request, params }) => {
            const { status_id } = (await request.json()) as { status_id: string }
            const apps = find(params.release_id)?.apps.map((app) => {
                if (app.app_id !== params.app_id) return app
                const name = sampleApps.find(({ app_id }) => app_id === app.app_id)?.name
                const preset = name === "iOS" || name === "Android" ? "store" : "web"
                const status = sampleDeliveryStatuses(app.app_id, preset).find(
                    ({ delivery_status_id }) => delivery_status_id === status_id,
                )
                return status ? { ...app, delivery_status_id: status_id, delivery_category: status.category } : app
            })
            return change(params.release_id, apps ? { apps } : {})
        }),
        http.post(`${RELEASES_PATH}/:release_id/ship`, async ({ request, params }) => {
            const { released_on = localToday() } = (await request.json()) as { released_on?: string }
            return change(params.release_id, { status_id: "released", stage: "released", released_on })
        }),
        http.delete(`${RELEASES_PATH}/:release_id`, ({ params }) => {
            const release = find(params.release_id)
            if (!release) return new HttpResponse(null, { status: NOT_FOUND })
            save({ ...release, deleted_at: new Date().toISOString() })
            return new HttpResponse(null, { status: NO_CONTENT })
        }),
        http.post(`${RELEASES_PATH}/:release_id/restore`, ({ params }) =>
            change(params.release_id, { deleted_at: null }),
        ),
    ]
}
