import { HttpResponse, http } from "msw"
import type { SessionDetail, SessionSummary } from "@/features/sessions"
import { sampleAgentChoices, sampleImageUrl } from "./session-samples"

const SESSIONS_PATH = "/api/workspaces/:slug/sessions"
const SESSION_PATH = `${SESSIONS_PATH}/:session_id`
const SIGNED_PUT_URL = "https://files.test/put"
const CREATED = 201
const ACCEPTED = 202
const NOT_FOUND = 404

export type RecordRequest = (name: string, body: unknown) => void

export const mockSessions = (list: readonly SessionSummary[], record?: RecordRequest) => [
    http.get(SESSIONS_PATH, () => HttpResponse.json(list)),
    http.post(SESSIONS_PATH, async ({ request }) => {
        record?.("start", await request.json())
        return HttpResponse.json({ session_id: "session-new" }, { status: CREATED })
    }),
]

export const mockSession = (session: SessionDetail, record?: RecordRequest) => [
    http.get(SESSION_PATH, ({ params }) =>
        params.session_id === session.session_id
            ? HttpResponse.json(session)
            : new HttpResponse(null, { status: NOT_FOUND }),
    ),
    http.post(`${SESSION_PATH}/messages`, async ({ request }) => {
        record?.("messages", await request.json())
        return new HttpResponse(null, { status: ACCEPTED })
    }),
    http.patch(SESSION_PATH, async ({ request }) => {
        record?.("options", await request.json())
        return new HttpResponse(null)
    }),
    http.post(`${SESSION_PATH}/approvals/:entry_id`, async ({ params, request }) => {
        record?.(`approval:${params.entry_id}`, await request.json())
        return new HttpResponse(null)
    }),
    http.post(`${SESSION_PATH}/stop`, () => {
        record?.("stop", null)
        return new HttpResponse(null, { status: ACCEPTED })
    }),
]

export const mockAgentChoices = () => [
    http.get("/api/workspaces/:slug/agent-choices", () => HttpResponse.json(sampleAgentChoices)),
]

export const mockUploads = () => [
    http.post("/api/workspaces/:slug/uploads", () =>
        HttpResponse.json({ path: "p/shot.png", upload: { url: SIGNED_PUT_URL, method: "PUT", headers: {} } }),
    ),
    http.put(SIGNED_PUT_URL, () => new HttpResponse(null)),
    http.post("/api/workspaces/:slug/files", () =>
        HttpResponse.json({ file_id: "file-1", name: "shot.png", mime: "image/png", size: 1 }, { status: CREATED }),
    ),
    http.get("/api/workspaces/:slug/files/:file_id", ({ params }) =>
        HttpResponse.json({
            file_id: params.file_id,
            name: "shot.png",
            mime: "image/png",
            size: 1,
            url: sampleImageUrl,
        }),
    ),
]
