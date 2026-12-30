import { toast } from "@denrei/kit/components/ui/toast"
import { type Query, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { useCallback, useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { type CurrentUser, meQueryKey } from "@/auth/queries"
import { type ApiMethod, api, apiErrorMessage } from "@/lib/api"
import { markOwnSync } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"
import { planPath } from "../../plans-data"
import type { Device, Mockup, MockupComment, PartEdit, PartPlace } from "../design-types"
import { applyEdits } from "../editor/apply-edits"
import {
    type ApprovedDrafts,
    type CachedMockups,
    changedIn,
    isWhole,
    MOCKUPS_MODEL,
    type MockupVersionSummary,
    type MockupView,
    mockupPath,
    mockupRequests,
    mockupsPath,
    type NewMockup,
    type NewMockupComment,
    planScope,
    type ReplacedMockup,
    rowsOf,
    unsavedMockups,
    VERSIONS_MODEL,
    withoutMockup,
} from "./mockup-cache"

export const MOCKUP_NAME_MAX_LENGTH = 255

export function useOpenMockup(workspace: string) {
    const navigate = useNavigate()
    return useCallback(
        ({ key }: Pick<Mockup, "key">) =>
            key && void navigate({ to: "/$workspace/mockups/$mockup_key", params: { workspace, mockup_key: key } }),
        [navigate, workspace],
    )
}

type Edited = Mockup & { is_kept: boolean; sync_id: number }
type ScreenEdits = { mockup_id: string; edits: readonly PartEdit[] }
/** A part of another screen and where it goes, with what then changes on that screen. */
export type PartMove = ScreenEdits & { part_id: string; place: PartPlace }
type Moved = Edited & { from: Mockup; part_id: string }

export type MockupActions = ReturnType<typeof useMockupActions>

export function useMockupActions(slug: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()

    return useMemo(() => {
        const allMockups = { queryKey: workspaceQueryKey(slug, MOCKUPS_MODEL) }
        const queueKey = (mockup_id: string) => `${slug}:${mockup_id}`

        const send = <Reply = Mockup>(method: ApiMethod, path: string, body: unknown = {}) =>
            api<Reply>(method, path, body, getToken)

        const reloadVersions = (mockup_id?: string) =>
            void queryClient.invalidateQueries({
                queryKey: workspaceQueryKey(slug, VERSIONS_MODEL, ...(mockup_id ? [mockup_id] : [])),
            })

        const reload = () => {
            void queryClient.invalidateQueries(allMockups)
            reloadVersions()
        }

        const report = (failure: unknown) => {
            reload()
            toast.add({ title: apiErrorMessage(failure), type: "error" })
        }

        const toastWithUndo = (title: string, undo: () => unknown) =>
            toast.add({ title, actionProps: { children: "Undo", onClick: () => void undo() } })

        const shownMockup = (mockup_id: string) =>
            queryClient
                .getQueriesData<CachedMockups>(allMockups)
                .flatMap(([, cached]) => rowsOf(cached))
                .find((row): row is Mockup => row.mockup_id === mockup_id && isWhole(row))

        const show = (mockup_id: string, change: Partial<Mockup>) =>
            queryClient.setQueriesData<CachedMockups>(allMockups, (cached) => changedIn(cached, mockup_id, change))

        const shownIn = (mockup_id: string) => ({
            ...allMockups,
            predicate: ({ state }: Query) =>
                rowsOf(state.data as CachedMockups | undefined).some((row) => row.mockup_id === mockup_id),
        })

        /** Stops a load that would bring the older screen back, and says whether there was one. */
        const holdQueries = (mockup_id: string) => {
            const isLoading = queryClient.isFetching(shownIn(mockup_id)) > 0
            void queryClient.cancelQueries(shownIn(mockup_id))
            return isLoading
        }

        const edited =
            (edits: readonly PartEdit[]) =>
            ({ content, approved_version }: Mockup) => ({
                content: content.parts ? { parts: applyEdits(content.parts, edits), html: null } : content,
                is_changed_since_approval: approved_version !== null,
            })

        /** A changed component also changes the approval of the screens that use it, so those load again. */
        const ownEdit = <Reply extends Edited>({ is_kept, sync_id, ...reply }: Reply) => {
            if (is_kept) toast.add({ title: "Newer changes on the board were kept." })
            if (reply.kind === "screen") markOwnSync(slug, sync_id)
            return reply
        }

        // Resolves to nothing after a toast when the change did not go through.
        const save = async <Reply extends Mockup>(
            mockup_id: string,
            request: () => Promise<Reply>,
            expected?: (mockup: Mockup) => Partial<Mockup>,
            onFailure: (failure: unknown) => void = report,
        ) => {
            const key = queueKey(mockup_id)
            const before = shownMockup(mockup_id)
            const unsaved = unsavedMockups.get(key) ?? { changes: 0, saved: before }
            unsaved.changes += 1
            unsavedMockups.set(key, unsaved)

            const saving = mockupRequests.saveInOrder(key, request)
            const isLoadingAgain = holdQueries(mockup_id)
            if (before && expected) show(mockup_id, expected(before))

            const settle = () => {
                unsaved.changes -= 1
                if (unsaved.changes > 0) return
                unsavedMockups.delete(key)
                if (unsaved.saved) show(mockup_id, unsaved.saved)
            }
            try {
                const reply = await saving
                unsaved.saved = reply
                settle()
                if (isLoadingAgain) reload()
                return reply
            } catch (failure) {
                settle()
                onFailure(failure)
                return undefined
            }
        }

        const change = (mockup_id: string, fields: Partial<Pick<Mockup, "name" | "device">>) => {
            const saving = save(mockup_id, () => send("PATCH", mockupPath(slug, mockup_id), fields))
            // The grid has only rows without content, and they change at once too.
            show(mockup_id, fields)
            return saving
        }

        const add = (mockup: Mockup, plan_id: string | null) => {
            if (plan_id)
                queryClient.setQueryData<Mockup[]>(
                    workspaceQueryKey(slug, MOCKUPS_MODEL, planScope(plan_id)),
                    (mockups) => mockups && [...mockups, mockup],
                )
            void queryClient.invalidateQueries({ queryKey: workspaceQueryKey(slug, MOCKUPS_MODEL, "") })
            return mockup
        }

        /** A copy is on every list that has the first one. A component is on those of all plans of its project. */
        const copy = (
            { mockup_id }: Pick<Mockup, "mockup_id">,
            kind: "variants" | "duplicate",
            plan_id: string | null = null,
        ) =>
            mockupRequests
                .sendAfterSaves(queueKey(mockup_id), () =>
                    send("POST", `${mockupPath(slug, mockup_id)}/${kind}`, plan_id ? { plan_id } : {}),
                )
                .then((created) => {
                    // A copy for a plan is on that plan's list, not on those of the first one.
                    if (!plan_id)
                        queryClient.setQueriesData<CachedMockups>(shownIn(mockup_id), (cached) =>
                            Array.isArray(cached) ? [...cached, created] : cached,
                        )
                    return add(created, plan_id)
                })
                .catch(report)

        const isSent = (request: Promise<unknown>) =>
            request.then(
                () => true,
                (failure) => {
                    report(failure)
                    return false
                },
            )

        const restore = async (mockup_id: string) => {
            const path = `${mockupPath(slug, mockup_id)}/restore`
            const isBack = await isSent(mockupRequests.sendAfterSaves(queueKey(mockup_id), () => send("POST", path)))
            if (isBack) reload()
            return isBack
        }

        const trash = (mockup_id: string) => {
            const path = mockupPath(slug, mockup_id)
            holdQueries(mockup_id)
            queryClient.setQueriesData<CachedMockups>(allMockups, (cached) => withoutMockup(cached, mockup_id))
            return isSent(mockupRequests.saveInOrder(queueKey(mockup_id), () => send<void>("DELETE", path)))
        }

        /** The server also saves a version, or marks one. */
        const saveWithVersion = async <Reply extends Mockup = Mockup>(
            mockup_id: string,
            path: string,
            expected?: () => Partial<Mockup>,
            body?: ApprovedDrafts,
        ) => {
            const reply = await save(mockup_id, () => send<Reply>("POST", path, body), expected)
            if (reply) reloadVersions(mockup_id)
            return reply
        }

        const putVersion = (mockup_id: string, number: number) =>
            saveWithVersion<ReplacedMockup>(mockup_id, `${mockupPath(slug, mockup_id)}/versions/${number}/restore`)

        const commentPath = (mockup_id: string, comment_id = "") =>
            `${mockupPath(slug, mockup_id)}/comments/${encodeURIComponent(comment_id)}`

        const usedPath = (mockup_id: string) => `${mockupPath(slug, mockup_id)}/use`

        return {
            /** The screens of a plan with every change made so far, also before React draws it. */
            shownIn: (plan_id: string) =>
                queryClient.getQueryData<Mockup[]>(workspaceQueryKey(slug, MOCKUPS_MODEL, planScope(plan_id))) ?? [],
            create: async ({ plan_id, ...input }: NewMockup) =>
                add(
                    await send("POST", plan_id ? `${planPath(slug, plan_id)}/mockups` : mockupsPath(slug), input),
                    plan_id,
                ),
            edit: (mockup_id: string, edits: readonly PartEdit[]) =>
                save(
                    mockup_id,
                    async () => ownEdit(await send<Edited>("POST", `${mockupPath(slug, mockup_id)}/edits`, { edits })),
                    edited(edits),
                ),
            /**
             * A part goes to another screen in one request, so a failure leaves both as they were. `shown` is what both
             * screens look like until the reply. Resolves to the id of the part there, or to nothing after a toast.
             */
            movePart: async (
                to: ScreenEdits,
                from: PartMove,
                shown: { to: readonly PartEdit[]; from: readonly PartEdit[] },
            ) => {
                const sent = Promise.all([to, from].map(({ mockup_id }) => mockupRequests.settled(queueKey(mockup_id))))
                    .then(() =>
                        send<Moved>("POST", `${mockupPath(slug, to.mockup_id)}/edits`, { edits: to.edits, from }),
                    )
                    .then(ownEdit)
                const [reply] = await Promise.all([
                    save(
                        to.mockup_id,
                        () => sent.then(({ from: _, part_id: __, ...mockup }) => mockup),
                        edited(shown.to),
                    ),
                    // The first one has told the person already.
                    save(from.mockup_id, () => sent.then((moved) => moved.from), edited(shown.from), reload),
                ])
                return reply && (await sent).part_id
            },
            rename: (mockup_id: string, name: string) => change(mockup_id, { name }),
            setDevice: (mockup_id: string, device: Device) => change(mockup_id, { device }),
            duplicate: (mockup: Pick<Mockup, "mockup_id">, plan_id?: string) => copy(mockup, "duplicate", plan_id),
            addVariant: async (mockup: Pick<Mockup, "mockup_id">) => {
                const variant = await copy(mockup, "variants")
                if (variant) void queryClient.invalidateQueries(shownIn(mockup.mockup_id))
                return variant
            },
            trash,
            restore,
            remove: async ({ mockup_id, name }: Pick<Mockup, "mockup_id" | "name">) => {
                if (await trash(mockup_id)) toastWithUndo(`Deleted “${name}”`, () => restore(mockup_id))
            },
            /** The first screen takes over the design of the variant and keeps its key. */
            chooseVariant: async ({
                mockup_id,
                variant_of_id,
                name,
            }: Pick<Mockup, "mockup_id" | "variant_of_id" | "name">) => {
                if (!variant_of_id) return undefined
                await mockupRequests.settled(queueKey(mockup_id))
                const replaced = await saveWithVersion<ReplacedMockup>(variant_of_id, usedPath(mockup_id))
                if (!replaced) return undefined
                // The variant is in the trash, so a load of it would fail.
                void queryClient.invalidateQueries({
                    ...allMockups,
                    predicate: ({ state }) => (state.data as Partial<MockupView> | undefined)?.mockup_id !== mockup_id,
                })
                toastWithUndo(`${replaced.key ?? replaced.name} now looks like “${name}”`, async () => {
                    if (await saveWithVersion(variant_of_id, `${usedPath(mockup_id)}/undo`)) reload()
                })
                return replaced
            },
            saveVersion: async (mockup_id: string) => {
                try {
                    const { number } = await mockupRequests.sendAfterSaves(queueKey(mockup_id), () =>
                        send<MockupVersionSummary>("POST", `${mockupPath(slug, mockup_id)}/versions`),
                    )
                    reloadVersions(mockup_id)
                    toast.add({ title: `Saved as version ${number}`, type: "success" })
                } catch (failure) {
                    report(failure)
                }
            },
            restoreVersion: async (mockup_id: string, number: number) => {
                const replaced = await putVersion(mockup_id, number)
                if (replaced)
                    toastWithUndo(`Restored version ${number}`, () => putVersion(mockup_id, replaced.saved_version))
            },
            approve: (mockup_id: string, drafts: ApprovedDrafts) =>
                saveWithVersion(mockup_id, `${mockupPath(slug, mockup_id)}/approve`, undefined, drafts),
            unapprove: (mockup_id: string) =>
                saveWithVersion(mockup_id, `${mockupPath(slug, mockup_id)}/unapprove`, () => ({
                    approved_version: null,
                    is_changed_since_approval: false,
                })),
            addComment: (mockup_id: string, comment: NewMockupComment) => {
                const me = queryClient.getQueryData<CurrentUser>(meQueryKey)
                const author = { user_id: me?.user_id ?? "", name: me?.name ?? "You" }
                return save(
                    mockup_id,
                    () => send("POST", `${mockupPath(slug, mockup_id)}/comments`, comment),
                    ({ comments }) => ({
                        comments: [
                            ...comments,
                            { ...comment, author, is_resolved: false, created_at: new Date().toISOString() },
                        ],
                    }),
                )
            },
            changeComment: (
                mockup_id: string,
                comment_id: string,
                fields: Partial<Pick<MockupComment, "body" | "is_resolved">>,
            ) =>
                save(
                    mockup_id,
                    () => send("PATCH", commentPath(mockup_id, comment_id), fields),
                    ({ comments }) => ({
                        comments: comments.map((comment) =>
                            comment.comment_id === comment_id ? { ...comment, ...fields } : comment,
                        ),
                    }),
                ),
            removeComment: async (mockup_id: string, comment: MockupComment) => {
                const path = commentPath(mockup_id, comment.comment_id)
                const isRemoved = await save(
                    mockup_id,
                    () => send("DELETE", path),
                    ({ comments }) => ({
                        comments: comments.filter(({ comment_id }) => comment_id !== comment.comment_id),
                    }),
                )
                if (!isRemoved) return
                toastWithUndo("Deleted the comment", () =>
                    save(
                        mockup_id,
                        () => send("POST", `${path}/restore`),
                        ({ comments }) => ({ comments: [...comments, comment] }),
                    ),
                )
            },
        }
    }, [slug, getToken, queryClient])
}
