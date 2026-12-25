import { localToday } from "@denrei/kit/lib/dates"
import { HttpResponse, http } from "msw"
import type { AppVersionView, AppView, SetVersionInput } from "@/features/apps"
import type { ReleaseChange, ReleaseDetail, ReleaseInput, ReleaseView } from "@/features/releases"
import {
    daysFromToday,
    sampleApps,
    sampleAppVersions,
    sampleReleaseActivity,
    sampleReleaseDetail,
    sampleReleaseStatuses,
    sampleReleaseViews,
    sampleUser,
} from "./sample-data"

const APPS_PATH = "/api/workspaces/:slug/projects/:project_id/apps"
const RELEASES_PATH = "/api/workspaces/:slug/projects/:project_id/releases"
const CREATED = 201
const NO_CONTENT = 204
const NOT_FOUND = 404
const UNPROCESSABLE = 422

const invalid = (field: string, message: string) =>
    HttpResponse.json({ message, errors: { [field]: [message] } }, { status: UNPROCESSABLE })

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
    const save = (saved: ReleaseView) => {
        releases = [...releases.filter((release) => release.release_id !== saved.release_id), saved]
        return saved
    }
    const find = (release_id: unknown) => releases.find((release) => release.release_id === release_id)
    const detail = (release: ReleaseView): ReleaseDetail => {
        const isOpen = release.stage === "planning" || release.stage === "stabilizing"
        return {
            release: { notes: sample.release.notes, release_notes: sample.release.release_notes, ...release },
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
        http.get("/api/workspaces/:slug/projects/:project_id/release-statuses", ({ params }) =>
            HttpResponse.json(sampleReleaseStatuses.filter((status) => status.project_id === params.project_id)),
        ),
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
                apps: apps.map((app) => ({ app_id: app.app_id, version: app.version ?? version })),
                created_at: now,
                updated_at: now,
                deleted_at: null,
            })
            return HttpResponse.json({ ...detail(release), version_hint: null }, { status: CREATED })
        }),
        http.patch(`${RELEASES_PATH}/:release_id`, async ({ request, params }) => {
            const { apps, ...input } = (await request.json()) as ReleaseChange
            const version = input.version ?? find(params.release_id)?.version ?? ""
            const status = sampleReleaseStatuses.find((candidate) => candidate.status_id === input.status_id)
            return change(params.release_id, {
                ...input,
                ...(status && { stage: status.category }),
                ...(apps && { apps: apps.map((app) => ({ app_id: app.app_id, version: app.version ?? version })) }),
            })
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
