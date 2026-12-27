import { HttpResponse, http } from "msw"
import type { Mockup, MockupComment, MockupVersion, PartEdit } from "@/features/plans/design/design-types"
import { applyEdits } from "@/features/plans/design/editor/apply-edits"
import type {
    MockupSummary,
    MockupVersionSummary,
    MockupView,
    NewMockup,
    NewMockupComment,
} from "@/features/plans/design/mockups/mockup-cache"
import { sampleMockups, sampleVersions } from "@/features/plans/design/mockups/mockups-sample"
import { samplePlans } from "@/features/plans/plans-sample"
import { sampleProjects, sampleUser } from "./sample-data"

const MOCKUPS_PATH = "/api/workspaces/:slug/mockups"
const MOCKUP_PATH = `${MOCKUPS_PATH}/:mockup_ref`
const PLAN_MOCKUPS_PATH = "/api/workspaces/:slug/plans/:plan_id/mockups"
const CREATED = 201
const NO_CONTENT = 204
const NOT_FOUND = 404
const SERVER_ERROR = 500
const FIRST_VARIANT_CODE = "A".charCodeAt(0)

const now = () => new Date().toISOString()
const missing = () => HttpResponse.json({ message: "Not found" }, { status: NOT_FOUND })
const me = { user_id: sampleUser.user_id, name: sampleUser.name }

export type MockPlanDesignOptions = {
    mockups?: readonly Mockup[]
    versions?: Readonly<Record<string, readonly MockupVersion[]>>
    /** Every change of a mockup answers with a server error. */
    failsToSave?: boolean
}

/** Mockups that live in memory, so what a person changes stays while the story is open. */
export function mockPlanDesign({
    mockups: initial = sampleMockups,
    versions: initialVersions = sampleVersions,
    failsToSave,
}: MockPlanDesignOptions = {}) {
    let mockups = structuredClone(initial) as Mockup[]
    const versions = structuredClone(initialVersions) as Record<string, MockupVersion[]>
    const trashed = new Map<string, Mockup>()
    const trashedComments = new Map<string, MockupComment>()
    let nextNumber = Math.max(0, ...mockups.map(({ key }) => Number(key?.split("-")[1] ?? 0))) + 1

    const find = (ref: unknown) => mockups.find(({ mockup_id, key }) => mockup_id === ref || key === ref)
    const versionsOf = ({ mockup_id }: Mockup) => (versions[mockup_id] ??= [])
    const componentsFor = (project_id: string | undefined) =>
        mockups.filter(({ kind, project }) => kind === "component" && project?.project_id === project_id)

    const viewOf = (mockup: Mockup): MockupView => {
        const root_id = mockup.variant_of_id ?? mockup.mockup_id
        const isInGroup = (other: Mockup) => other.mockup_id === root_id || other.variant_of_id === root_id
        return {
            ...mockup,
            components: componentsFor(mockup.project?.project_id),
            variants: mockups.filter((other) => other !== mockup && isInGroup(other)),
        }
    }

    const failure = () => HttpResponse.json({ message: "Could not save. Try again." }, { status: SERVER_ERROR })

    const put = (mockup: Mockup) => {
        mockups = mockups.map((other) => (other.mockup_id === mockup.mockup_id ? mockup : other))
        return mockup
    }

    const change = (ref: unknown, next: (mockup: Mockup) => Partial<Mockup>) => {
        if (failsToSave) return failure()
        const mockup = find(ref)
        return mockup ? HttpResponse.json(put({ ...mockup, ...next(mockup), updated_at: now() })) : missing()
    }

    const edited =
        (edits: PartEdit[]) =>
        ({ content, approved_version }: Mockup): Partial<Mockup> =>
            content.parts
                ? {
                      content: { parts: applyEdits(content.parts, edits), html: null },
                      is_changed_since_approval: approved_version !== null,
                  }
                : {}

    const isSameContent = (a: Mockup["content"] | undefined, b: Mockup["content"]) =>
        JSON.stringify(a) === JSON.stringify(b)

    const saveVersion = (mockup: Mockup, prompt: string | null = null): MockupVersion => {
        const saved = versionsOf(mockup)
        const newest = saved.at(-1)
        if (newest && isSameContent(newest.content, mockup.content)) return newest
        const version = {
            number: (newest?.number ?? 0) + 1,
            content: mockup.content,
            prompt,
            author: me,
            created_at: now(),
            approved_at: null,
        }
        saved.push(version)
        return version
    }

    const add = (mockup: Omit<Mockup, "mockup_id" | "key" | "updated_at">) => {
        const created: Mockup = {
            ...mockup,
            mockup_id: crypto.randomUUID(),
            key: mockup.kind === "screen" ? `MCK-${nextNumber++}` : null,
            updated_at: now(),
        }
        mockups = [...mockups, created]
        return created
    }

    const create = (input: Omit<NewMockup, "plan_id">, plan: Mockup["plan"]) => {
        if (failsToSave) return failure()
        const project = sampleProjects.find(({ project_id }) => project_id === input.project_id)
        const mockup = add({
            kind: "screen",
            ...input,
            plan: input.kind === "component" ? null : plan,
            project: project ? { project_id: project.project_id, key: project.key, name: project.name } : null,
            variant_of_id: null,
            source_path: input.source_path ?? null,
            approved_version: null,
            is_changed_since_approval: false,
            comments: [],
        })
        return HttpResponse.json(mockup, { status: CREATED })
    }

    const copy = (ref: unknown, fieldsOf: (mockup: Mockup) => Partial<Mockup>) => {
        if (failsToSave) return failure()
        const mockup = find(ref)
        if (!mockup) return missing()
        const created = add({
            ...mockup,
            approved_version: null,
            is_changed_since_approval: false,
            comments: [],
            ...fieldsOf(mockup),
        })
        return HttpResponse.json(created, { status: CREATED })
    }

    /** Saves what is there now, then puts other content in its place. */
    const replace = (mockup: Mockup, content: Mockup["content"], prompt: string) => {
        const { number } = saveVersion(mockup)
        const approved = versionsOf(mockup).find((version) => version.number === mockup.approved_version)
        const replaced = put({
            ...mockup,
            content,
            is_changed_since_approval: approved !== undefined && !isSameContent(approved.content, content),
            updated_at: now(),
        })
        saveVersion(replaced, prompt)
        return HttpResponse.json({ ...replaced, saved_version: number })
    }

    const changeComments = (ref: unknown, next: (comments: MockupComment[]) => MockupComment[]) =>
        change(ref, ({ comments, updated_at }) => ({ comments: next(comments), updated_at }))

    return [
        http.get(MOCKUPS_PATH, () =>
            HttpResponse.json(
                mockups
                    .filter(({ kind }) => kind === "screen")
                    .map(({ content: _, comments: __, ...summary }): MockupSummary => summary),
            ),
        ),
        http.get(PLAN_MOCKUPS_PATH, ({ params }) => {
            const plan = samplePlans.find(({ plan_id }) => plan_id === params.plan_id)
            const screens = mockups.filter(
                (mockup) => mockup.kind === "screen" && mockup.plan?.plan_id === params.plan_id,
            )
            return HttpResponse.json([...screens, ...componentsFor(plan?.project?.project_id)])
        }),
        http.post(PLAN_MOCKUPS_PATH, async ({ params, request }) => {
            const plan = samplePlans.find(({ plan_id }) => plan_id === params.plan_id)
            const input = (await request.json()) as NewMockup
            return create(input, plan ? { plan_id: plan.plan_id, title: plan.title } : null)
        }),
        http.post(MOCKUPS_PATH, async ({ request }) => create((await request.json()) as NewMockup, null)),
        http.get(MOCKUP_PATH, ({ params }) => {
            const mockup = find(params.mockup_ref)
            return mockup ? HttpResponse.json(viewOf(mockup)) : missing()
        }),
        http.patch(MOCKUP_PATH, async ({ params, request }) => {
            const fields = (await request.json()) as Partial<Mockup>
            return change(params.mockup_ref, () => fields)
        }),
        http.delete(MOCKUP_PATH, ({ params }) => {
            if (failsToSave) return failure()
            const mockup = find(params.mockup_ref)
            if (!mockup) return missing()
            trashed.set(mockup.mockup_id, mockup)
            mockups = mockups.filter((other) => other !== mockup)
            return new HttpResponse(null, { status: NO_CONTENT })
        }),
        http.post(`${MOCKUP_PATH}/restore`, ({ params }) => {
            const mockup = trashed.get(String(params.mockup_ref))
            if (!mockup) return missing()
            mockups = [...mockups, mockup]
            return HttpResponse.json(mockup)
        }),
        http.post(`${MOCKUP_PATH}/edits`, async ({ params, request }) => {
            const { edits, from } = (await request.json()) as {
                edits: PartEdit[]
                from?: { mockup_id: string; edits: PartEdit[] }
            }
            const changed = change(params.mockup_ref, edited(edits))
            if (!changed.ok) return changed
            const reply = { ...(await changed.json()), sync_id: 0 }
            if (!from) return HttpResponse.json(reply)
            const source = change(from.mockup_id, edited(from.edits))
            return source.ok ? HttpResponse.json({ ...reply, from: await source.json() }) : source
        }),
        http.post(`${MOCKUP_PATH}/duplicate`, async ({ params, request }) => {
            const { plan_id } = (await request.json()) as { plan_id?: string }
            const plan = samplePlans.find((candidate) => candidate.plan_id === plan_id)
            return copy(params.mockup_ref, ({ name }) => ({
                name: `${name} copy`,
                variant_of_id: null,
                ...(plan && { plan: { plan_id: plan.plan_id, title: plan.title } }),
            }))
        }),
        http.post(`${MOCKUP_PATH}/variants`, ({ params }) =>
            copy(params.mockup_ref, (mockup) => {
                const root_id = mockup.variant_of_id ?? mockup.mockup_id
                const siblings = mockups.filter(({ variant_of_id }) => variant_of_id === root_id)
                const letter = String.fromCharCode(FIRST_VARIANT_CODE + siblings.length + 1)
                return { name: `${find(root_id)?.name ?? mockup.name} ${letter}`, variant_of_id: root_id }
            }),
        ),
        http.post(`${MOCKUP_PATH}/use`, ({ params }) => {
            if (failsToSave) return failure()
            const variant = find(params.mockup_ref)
            const root = find(variant?.variant_of_id)
            if (!variant || !root) return missing()
            trashed.set(variant.mockup_id, variant)
            mockups = mockups.filter((other) => other !== variant)
            return replace(root, variant.content, `Use ${variant.name}`)
        }),
        http.get(`${MOCKUP_PATH}/versions`, ({ params }) => {
            const mockup = find(params.mockup_ref)
            if (!mockup) return missing()
            return HttpResponse.json(
                versionsOf(mockup)
                    .map(
                        ({ content, ...summary }): MockupVersionSummary => ({
                            ...summary,
                            is_current: isSameContent(content, mockup.content),
                        }),
                    )
                    .reverse(),
            )
        }),
        http.post(`${MOCKUP_PATH}/versions`, ({ params }) => {
            if (failsToSave) return failure()
            const mockup = find(params.mockup_ref)
            return mockup ? HttpResponse.json(saveVersion(mockup)) : missing()
        }),
        http.get(`${MOCKUP_PATH}/versions/:number`, ({ params }) => {
            const mockup = find(params.mockup_ref)
            const version = mockup && versionsOf(mockup).find(({ number }) => number === Number(params.number))
            return version
                ? HttpResponse.json({ ...version, components: componentsFor(mockup.project?.project_id) })
                : missing()
        }),
        http.post(`${MOCKUP_PATH}/versions/:number/restore`, ({ params }) => {
            if (failsToSave) return failure()
            const mockup = find(params.mockup_ref)
            const version = mockup && versionsOf(mockup).find(({ number }) => number === Number(params.number))
            return version ? replace(mockup, version.content, `Restore version ${version.number}`) : missing()
        }),
        http.post(`${MOCKUP_PATH}/approve`, ({ params }) =>
            change(params.mockup_ref, (mockup) => {
                const version = saveVersion(mockup)
                version.approved_at = now()
                return { approved_version: version.number, is_changed_since_approval: false }
            }),
        ),
        http.post(`${MOCKUP_PATH}/unapprove`, ({ params }) =>
            change(params.mockup_ref, () => ({ approved_version: null, is_changed_since_approval: false })),
        ),
        http.post(`${MOCKUP_PATH}/comments`, async ({ params, request }) => {
            const comment = (await request.json()) as NewMockupComment
            return changeComments(params.mockup_ref, (comments) => [
                ...comments,
                { ...comment, author: me, is_resolved: false, created_at: now() },
            ])
        }),
        http.patch(`${MOCKUP_PATH}/comments/:comment_id`, async ({ params, request }) => {
            const fields = (await request.json()) as Partial<MockupComment>
            return changeComments(params.mockup_ref, (comments) =>
                comments.map((comment) =>
                    comment.comment_id === params.comment_id ? { ...comment, ...fields } : comment,
                ),
            )
        }),
        http.delete(`${MOCKUP_PATH}/comments/:comment_id`, ({ params }) =>
            changeComments(params.mockup_ref, (comments) => {
                const comment = comments.find(({ comment_id }) => comment_id === params.comment_id)
                if (comment) trashedComments.set(comment.comment_id, comment)
                return comments.filter((other) => other !== comment)
            }),
        ),
        http.post(`${MOCKUP_PATH}/comments/:comment_id/restore`, ({ params }) => {
            const comment = trashedComments.get(String(params.comment_id))
            return comment ? changeComments(params.mockup_ref, (comments) => [...comments, comment]) : missing()
        }),
    ]
}
