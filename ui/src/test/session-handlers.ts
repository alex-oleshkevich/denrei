import { HttpResponse, http } from "msw"
import type { MemberRef, SessionDetail, SessionSummary } from "@/features/sessions"
import { sampleAgentChoices, sampleImageUrl } from "./session-samples"

const SESSIONS_PATH = "/api/workspaces/:slug/sessions"
const SESSION_PATH = `${SESSIONS_PATH}/:session_id`
const SIGNED_PUT_URL = "https://files.test/put"
const CREATED = 201
const ACCEPTED = 202
const NOT_FOUND = 404
const SERVER_ERROR = 500
const FALLBACK_MEMBER: MemberRef = { user_id: "01900000-0000-7000-8000-0000000007a9", name: "Dana" }

export type RecordRequest = (name: string, body: unknown) => void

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
            const body = (await request.json()) as { text: string }
            record?.("messages", body)
            nextEntry += 1
            const isQueued = session.status === "running"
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
                        queue_position: 0,
                        steer: null,
                        at: new Date().toISOString(),
                        sent_at: isQueued ? null : new Date().toISOString(),
                    },
                ],
            }
            return HttpResponse.json({}, { status: ACCEPTED })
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
        fileLink,
    ]
}

export const mockAgentChoices = () => [
    http.get("/api/workspaces/:slug/agent-choices", () => HttpResponse.json(sampleAgentChoices)),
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
