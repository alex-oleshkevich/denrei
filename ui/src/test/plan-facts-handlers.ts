import { HttpResponse, http } from "msw"
import type { ReferenceData } from "@/features/issues"
import {
    changeFact,
    type FactChange,
    type NewFact,
    type PlanFact,
    withFact,
    withoutFact,
} from "@/features/plans/facts/facts-data"
import { factsByPlan } from "@/features/plans/facts/facts-sample"
import { samplePlan } from "@/features/plans/plans-sample"
import { SAMPLE_PICTURE_ID, sampleReferences } from "@/features/plans/references/references-sample"
import { scratchpadByPlan } from "@/features/plans/scratchpad/scratchpad-sample"
import { MIB } from "./attachment-files"
import { sampleUser } from "./sample-data"
import { SIGNED_PUT_URL } from "./session-handlers"

const PLAN_PATH = "/api/workspaces/:slug/plans/:plan_id"
const FACT_PATH = `${PLAN_PATH}/facts/:plan_item_id`
const REFERENCE_PATH = `${PLAN_PATH}/references/:reference_id`
const CREATED = 201
const NO_CONTENT = 204
const NOT_FOUND = 404
const CONFLICT = 409
const UNPROCESSABLE = 422
const SERVER_ERROR = 500
const FILE_LIMIT_MB = 25

const failure = () => HttpResponse.json({ message: "Could not save. Try again." }, { status: SERVER_ERROR })
const missing = () => HttpResponse.json({ message: "Not found" }, { status: NOT_FOUND })

const samplePicture = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="#dbe4f0"/><path d="M40 330 180 210l90 60 130-160 200 140" fill="none" stroke="#4f6fa8" stroke-width="8"/><circle cx="270" cy="270" r="42" fill="#e5484d" opacity=".5"/><circle cx="400" cy="112" r="60" fill="#e5484d" opacity=".5"/></svg>')}`

export type MockPlanFactsOptions = {
    /** Every change answers with a server error. */
    failsToSave?: boolean
    facts?: Record<string, PlanFact[]>
    scratchpads?: Record<string, string>
    references?: Record<string, ReferenceData[]>
}

/** Facts, the scratchpad and the references of a plan. They live in memory while the story is open. */
export function mockPlanFacts({
    failsToSave,
    facts: initialFacts = factsByPlan,
    scratchpads: initialScratchpads = scratchpadByPlan,
    references: initialReferences = { [samplePlan.plan_id]: sampleReferences },
}: MockPlanFactsOptions = {}) {
    const facts = new Map(Object.entries(initialFacts))
    const scratchpads = new Map(Object.entries(initialScratchpads))
    const references = new Map(Object.entries(initialReferences))
    const trashedFacts = new Map<string, PlanFact>()
    const files = new Map([
        [SAMPLE_PICTURE_ID, { name: "dead-zones-berlin.png", mime: "image/png" }],
        ["file-interviews", { name: "courier-interviews.pdf", mime: "application/pdf" }],
    ])
    const attachedFiles = new Map<string, ReferenceData>()

    const changeFacts = (plan_id: unknown, next: (facts: PlanFact[]) => PlanFact[]) => {
        if (failsToSave) return failure()
        const changed = next(facts.get(String(plan_id)) ?? [])
        facts.set(String(plan_id), changed)
        return HttpResponse.json(changed)
    }

    const referencesOf = (plan_id: unknown) => references.get(String(plan_id)) ?? []

    return [
        http.get(`${PLAN_PATH}/facts`, ({ params }) => HttpResponse.json(facts.get(String(params.plan_id)) ?? [])),
        http.post(`${PLAN_PATH}/facts`, async ({ params, request }) => {
            const fact = (await request.json()) as NewFact
            return changeFacts(params.plan_id, (current) => withFact(current, fact))
        }),
        http.patch(FACT_PATH, async ({ params, request }) => {
            const change = (await request.json()) as FactChange
            return changeFacts(params.plan_id, (current) => changeFact(current, String(params.plan_item_id), change))
        }),
        http.delete(FACT_PATH, ({ params }) => {
            const id = String(params.plan_item_id)
            return changeFacts(params.plan_id, (current) => {
                const fact = current.find(({ plan_item_id }) => plan_item_id === id)
                if (fact) trashedFacts.set(id, fact)
                return withoutFact(current, id)
            })
        }),
        http.post(`${FACT_PATH}/restore`, ({ params }) => {
            const fact = trashedFacts.get(String(params.plan_item_id))
            return fact ? changeFacts(params.plan_id, (current) => [...current, fact]) : missing()
        }),
        http.get(`${PLAN_PATH}/scratchpad`, ({ params }) =>
            HttpResponse.json({ text: scratchpads.get(String(params.plan_id)) ?? "" }),
        ),
        http.put(`${PLAN_PATH}/scratchpad`, async ({ params, request }) => {
            if (failsToSave) return failure()
            const { text, base = "" } = (await request.json()) as { text: string; base?: string }
            const current = scratchpads.get(String(params.plan_id)) ?? ""
            if (current !== text && current !== base)
                return HttpResponse.json(
                    { message: "Someone else changed these notes. Reload the page, then restore your text." },
                    { status: CONFLICT },
                )
            scratchpads.set(String(params.plan_id), text)
            return new HttpResponse(null, { status: NO_CONTENT })
        }),
        http.get(`${PLAN_PATH}/references`, ({ params }) =>
            HttpResponse.json({ references: referencesOf(params.plan_id) }),
        ),
        http.post(`${PLAN_PATH}/references`, async ({ params, request }) => {
            if (failsToSave) return failure()
            const input = (await request.json()) as { file_id?: string; url?: string; name?: string }
            const file = files.get(input.file_id ?? "")
            const reference: ReferenceData = attachedFiles.get(input.file_id ?? "") ?? {
                reference_id: crypto.randomUUID(),
                file_id: input.file_id ?? null,
                url: input.url ?? null,
                name: input.name ?? file?.name ?? "file",
                kind: input.url ? "link" : file?.mime.startsWith("image/") ? "image" : "file",
                summary: "",
                added_by: sampleUser.user_id,
            }
            references.set(String(params.plan_id), [...referencesOf(params.plan_id), reference])
            return HttpResponse.json(reference, { status: CREATED })
        }),
        http.patch(REFERENCE_PATH, async ({ params, request }) => {
            if (failsToSave) return failure()
            const change = (await request.json()) as Partial<ReferenceData>
            const changed = referencesOf(params.plan_id).map((reference) =>
                reference.reference_id === params.reference_id ? { ...reference, ...change } : reference,
            )
            references.set(String(params.plan_id), changed)
            return HttpResponse.json(changed.find(({ reference_id }) => reference_id === params.reference_id))
        }),
        http.delete(REFERENCE_PATH, ({ params }) => {
            if (failsToSave) return failure()
            const current = referencesOf(params.plan_id)
            const removed = current.find(({ reference_id }) => reference_id === params.reference_id)
            if (removed?.file_id) attachedFiles.set(removed.file_id, removed)
            references.set(
                String(params.plan_id),
                current.filter((reference) => reference !== removed),
            )
            return new HttpResponse(null, { status: NO_CONTENT })
        }),
        http.post("/api/workspaces/:slug/uploads", async ({ request }) => {
            const { size } = (await request.json()) as { size: number }
            const message = `The file must be ${FILE_LIMIT_MB} MB or smaller.`
            if (size > FILE_LIMIT_MB * MIB)
                return HttpResponse.json({ message, errors: { size: [message] } }, { status: UNPROCESSABLE })
            return HttpResponse.json({ path: "p/file", upload: { url: SIGNED_PUT_URL, method: "PUT", headers: {} } })
        }),
        http.put(SIGNED_PUT_URL, () => new HttpResponse(null)),
        http.post("/api/workspaces/:slug/files", async ({ request }) => {
            const { name, mime } = (await request.json()) as { name: string; mime: string }
            const file_id = crypto.randomUUID()
            files.set(file_id, { name, mime })
            return HttpResponse.json({ file_id, name, mime, size: 1 }, { status: CREATED })
        }),
        http.get("/api/workspaces/:slug/files/:file_id", ({ params }) => {
            const file = files.get(String(params.file_id))
            if (!file) return undefined
            const url = file.mime.startsWith("image/") ? samplePicture : `https://files.example.com/${params.file_id}`
            return HttpResponse.json({ file_id: params.file_id, ...file, size: 1, url })
        }),
    ]
}
