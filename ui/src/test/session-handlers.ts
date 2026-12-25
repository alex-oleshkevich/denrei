import { HttpResponse, http } from "msw"
import {
    type AgentChoice,
    type MemberRef,
    type SendInput,
    type SessionDetail,
    type SessionEntry,
    type SessionSummary,
    waitingMessages,
} from "@/features/sessions"
import { sampleAgentChoices, sampleImageUrl } from "./session-samples"

const SESSIONS_PATH = "/api/workspaces/:slug/sessions"
const SESSION_PATH = `${SESSIONS_PATH}/:session_id`
export const SIGNED_PUT_URL = "https://files.test/put"
const CREATED = 201
const ACCEPTED = 202
const NO_CONTENT = 204
export const NOT_FOUND = 404
export const CONFLICT = 409
const SERVER_ERROR = 500
const FALLBACK_MEMBER: MemberRef = { user_id: "01900000-0000-7000-8000-0000000007a9", name: "Dana" }

export type RecordRequest = (name: string, body: unknown) => void

type MessageEdit = { text?: string; position?: number }

function reorderWaiting(entries: SessionEntry[], entry_id: string, position: number): SessionEntry[] {
    const order = waitingMessages(entries).filter((entry) => entry.entry_id !== entry_id)
    const moved = entries.find((entry) => entry.entry_id === entry_id)
    if (moved?.kind !== "prompt") return entries
    order.splice(position, 0, moved)
    return entries.map((entry) => {
        const index = order.findIndex((waiting) => waiting.entry_id === entry.entry_id)
        return entry.kind === "prompt" && index >= 0 ? { ...entry, queue_position: index } : entry
    })
}

const fileLink = http.get("/api/workspaces/:slug/files/:file_id", ({ params }) =>
    HttpResponse.json({
        file_id: params.file_id,
        name: "shot.png",
        mime: "image/png",
        size: 1,
        url: sampleImageUrl,
    }),
)

export const mockSessions = (list: readonly SessionSummary[], record?: RecordRequest) => [
    http.get(SESSIONS_PATH, ({ request }) => {
        const projectKey = new URL(request.url).searchParams.get("project")
        return HttpResponse.json(projectKey ? list.filter(({ project }) => project?.key === projectKey) : list)
    }),
    http.post(SESSIONS_PATH, async ({ request }) => {
        record?.("start", await request.json())
        return HttpResponse.json({ session_id: "session-new" }, { status: CREATED })
    }),
]

export const mockSession = (initial: SessionDetail, record?: RecordRequest) => {
    let session = structuredClone(initial)
    let nextEntry = 0

    return [
        http.get(SESSION_PATH, ({ params }) =>
            params.session_id === session.session_id
                ? HttpResponse.json(session)
                : new HttpResponse(null, { status: NOT_FOUND }),
        ),
        http.post(`${SESSION_PATH}/messages`, async ({ request }) => {
            const body = (await request.json()) as SendInput
            record?.("messages", body)
            nextEntry += 1
            const isQueued = session.status === "running"
            const isSteer = isQueued && body.mode === "steer"
            session = {
                ...session,
                entries: [
                    ...session.entries,
                    {
                        kind: "prompt",
                        entry_id: `sent-${nextEntry}`,
                        author: session.started_by ?? FALLBACK_MEMBER,
                        text: body.text,
                        attachments: [],
                        is_queued: isQueued,
                        queue_position: isSteer ? 0 : waitingMessages(session.entries).length,
                        steer: isSteer ? "requested" : null,
                        at: new Date().toISOString(),
                        sent_at: isQueued ? null : new Date().toISOString(),
                    },
                ],
            }
            return HttpResponse.json({}, { status: ACCEPTED })
        }),
        http.patch(`${SESSION_PATH}/messages/:entry_id`, async ({ params, request }) => {
            const body = (await request.json()) as MessageEdit
            record?.(`message:${params.entry_id}`, body)
            const entry_id = params.entry_id as string
            const entries =
                body.position === undefined
                    ? session.entries.map((entry) =>
                          entry.kind === "prompt" && entry.entry_id === entry_id
                              ? { ...entry, text: body.text ?? entry.text, steer: null }
                              : entry,
                      )
                    : reorderWaiting(session.entries, entry_id, body.position)
            session = { ...session, entries }
            return HttpResponse.json(entries.find((entry) => entry.entry_id === entry_id))
        }),
        http.delete(`${SESSION_PATH}/messages/:entry_id`, ({ params }) => {
            record?.(`remove:${params.entry_id}`, null)
            session = { ...session, entries: session.entries.filter((entry) => entry.entry_id !== params.entry_id) }
            return new HttpResponse(null, { status: NO_CONTENT })
        }),
        http.post(`${SESSION_PATH}/messages/:entry_id/steer`, ({ params }) => {
            record?.(`steer:${params.entry_id}`, null)
            session = {
                ...session,
                entries: reorderWaiting(session.entries, params.entry_id as string, 0).map((entry) =>
                    entry.kind === "prompt" && entry.entry_id === params.entry_id
                        ? { ...entry, steer: "requested" }
                        : entry,
                ),
            }
            return HttpResponse.json({})
        }),
        http.patch(SESSION_PATH, async ({ request }) => {
            record?.("options", await request.json())
            return HttpResponse.json({})
        }),
        http.post(`${SESSION_PATH}/approvals/:entry_id`, async ({ params, request }) => {
            const body = (await request.json()) as { option_id: string }
            record?.(`approval:${params.entry_id}`, body)
            session = {
                ...session,
                status: "running",
                entries: session.entries.map((entry) =>
                    entry.kind === "approval" && entry.entry_id === params.entry_id
                        ? { ...entry, answer: { option_id: body.option_id, by: session.started_by ?? FALLBACK_MEMBER } }
                        : entry,
                ),
            }
            return HttpResponse.json({})
        }),
        http.post(`${SESSION_PATH}/stop`, () => {
            record?.("stop", null)
            return HttpResponse.json({}, { status: ACCEPTED })
        }),
        http.post(`${SESSION_PATH}/release`, () => {
            record?.("release", null)
            session = {
                ...session,
                entries: session.entries.map((entry) =>
                    entry.kind === "stop" ? { ...entry, holds_queue: false } : entry,
                ),
            }
            return new HttpResponse(null, { status: NO_CONTENT })
        }),
        fileLink,
    ]
}

export const mockAgentChoices = (agents: readonly AgentChoice[] = sampleAgentChoices) => [
    http.get("/api/workspaces/:slug/agent-choices", () => HttpResponse.json(agents)),
]

export const mockUploads = (record?: RecordRequest, failName?: string) => [
    http.post("/api/workspaces/:slug/uploads", async ({ request }) => {
        record?.("upload", await request.json())
        return HttpResponse.json({ path: "p/shot.png", upload: { url: SIGNED_PUT_URL, method: "PUT", headers: {} } })
    }),
    http.put(SIGNED_PUT_URL, () => new HttpResponse(null)),
    http.post("/api/workspaces/:slug/files", async ({ request }) => {
        const body = (await request.json()) as { name: string; mime: string }
        if (body.name === failName) return new HttpResponse(null, { status: SERVER_ERROR })
        record?.("file", body)
        return HttpResponse.json({ file_id: `file-${body.name}`, ...body, size: 1 }, { status: CREATED })
    }),
    fileLink,
]
