import { type UseQueryResult, useQueryClient } from "@tanstack/react-query"
import { useAuthAdapter } from "@/auth/adapter"
import { api, type TokenGetter } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"
import { planPath } from "../../plans-data"
import type { Mockup } from "../design-types"
import type { IssueMockup } from "./IssueMockups"
import {
    isMissing,
    MOCKUPS_MODEL,
    type MockupPreview,
    type MockupPreviews,
    type MockupSummary,
    type MockupVersionSummary,
    type MockupVersionView,
    type MockupView,
    mockupPath,
    mockupRequests,
    mockupsPath,
    planScope,
    VERSIONS_MODEL,
} from "./mockup-cache"

const MAX_RETRIES = 2
const PREVIEWS_PER_REQUEST = 48
const PREVIEWS_MODEL = "mockup_previews"

const stateOf = (
    { isLoading, isError, refetch }: Pick<UseQueryResult, "isLoading" | "isError" | "refetch">,
    what: string,
) => ({
    isLoading,
    error: isError ? `Could not load ${what}. Try again.` : undefined,
    retry: () => void refetch(),
})

/** The screens of a plan, and the components of its project. */
export function useMockups(slug: string, { planId }: { planId: string }) {
    const { getToken } = useAuthAdapter()
    const scope = planScope(planId)
    const query = useLiveFetch(
        slug,
        MOCKUPS_MODEL,
        scope,
        () => api<Mockup[]>("GET", `${planPath(slug, planId)}/mockups`, undefined, getToken),
        { ownSaves: mockupRequests.allSettled },
    )

    return { mockups: query.data, ...stateOf(query, "the mockups") }
}

/** Every screen of the workspace, without its content. */
export function useMockupList(slug: string) {
    const { getToken } = useAuthAdapter()
    const query = useLiveFetch(slug, [MOCKUPS_MODEL, "plans", "projects"], "", () =>
        api<MockupSummary[]>("GET", mockupsPath(slug), undefined, getToken),
    )

    return { mockups: query.data, ...stateOf(query, "the mockups") }
}

export function useMockup(slug: string, key: string) {
    const { getToken } = useAuthAdapter()
    // Its plan and the issues that are built from it can change without it.
    const query = useLiveFetch(
        slug,
        [MOCKUPS_MODEL, "plans", "issues"],
        key,
        () => api<MockupView>("GET", mockupPath(slug, key), undefined, getToken),
        {
            ownSaves: mockupRequests.allSettled,
            retry: (count, error) => !isMissing(error) && count < MAX_RETRIES,
        },
    )

    return { mockup: query.data, notFound: isMissing(query.error), ...stateOf(query, "the mockup") }
}

export function useMockupVersions(slug: string, mockupId: string) {
    const { getToken } = useAuthAdapter()
    const query = useLiveFetch(slug, [VERSIONS_MODEL, MOCKUPS_MODEL], mockupId, async () => {
        await mockupRequests.settled(`${slug}:${mockupId}`)
        return api<MockupVersionSummary[]>("GET", `${mockupPath(slug, mockupId)}/versions`, undefined, getToken)
    })

    return { versions: query.data, ...stateOf(query, "the versions") }
}

export function useMockupVersion(slug: string, mockupId: string, number: number | undefined) {
    const { getToken } = useAuthAdapter()
    const scope = number === undefined ? undefined : `${mockupId}:${number}`
    const query = useLiveFetch(slug, VERSIONS_MODEL, scope, () =>
        api<MockupVersionView>("GET", `${mockupPath(slug, mockupId)}/versions/${number}`, undefined, getToken),
    )

    return { version: query.data, ...stateOf(query, "this version") }
}

export function useIssueMockups(slug: string, issueKey: string, issueId: string) {
    const { getToken } = useAuthAdapter()
    const path = `/api/workspaces/${encodeURIComponent(slug)}/issues/${encodeURIComponent(issueKey)}/mockups`
    // Create links them, and their names and approvals change on their own.
    const query = useLiveFetch(slug, ["issue_mockups", MOCKUPS_MODEL, "issues"], issueId, () =>
        api<IssueMockup[]>("GET", path, undefined, getToken),
    )

    return { mockups: query.data, ...stateOf(query, "the mockups") }
}

type AskedPreview = {
    mockup_id: string
    resolve: (preview: MockupPreview) => void
    reject: (failure: unknown) => void
}

const askedPreviews = new Map<string, AskedPreview[]>()

async function sendPreviews(slug: string, asked: readonly AskedPreview[], getToken: TokenGetter) {
    const ids = asked.map(({ mockup_id }) => encodeURIComponent(mockup_id)).join(",")
    const path = `/api/workspaces/${encodeURIComponent(slug)}/mockup-previews?ids=${ids}`
    try {
        const { screens, components } = await api<MockupPreviews>("GET", path, undefined, getToken)
        const contents = new Map(screens.map((screen) => [screen.mockup_id, screen.content]))
        for (const { mockup_id, resolve, reject } of asked) {
            const content = contents.get(mockup_id)
            if (content) resolve({ content, components })
            else reject(new Error("This screen is gone"))
        }
    } catch (failure) {
        for (const { reject } of asked) reject(failure)
    }
}

/** The previews that are asked for in one tick go in one request. */
function loadPreview(slug: string, mockup_id: string, getToken: TokenGetter) {
    return new Promise<MockupPreview>((resolve, reject) => {
        const batch = askedPreviews.get(slug) ?? []
        if (batch.length === 0) {
            askedPreviews.set(slug, batch)
            setTimeout(() => {
                askedPreviews.delete(slug)
                for (let start = 0; start < batch.length; start += PREVIEWS_PER_REQUEST)
                    void sendPreviews(slug, batch.slice(start, start + PREVIEWS_PER_REQUEST), getToken)
            })
        }
        batch.push({ mockup_id, resolve, reject })
    })
}

export function useMockupPreview(slug: string, mockupId: string) {
    const { getToken } = useAuthAdapter()
    const client = useQueryClient()
    const { data, isError } = useLiveFetch(
        slug,
        [PREVIEWS_MODEL, MOCKUPS_MODEL],
        mockupId,
        () => loadPreview(slug, mockupId, getToken),
        {
            // Only the screen itself and the components it can use change its preview.
            ignores: (_, changes) => {
                const key = workspaceQueryKey(slug, PREVIEWS_MODEL, mockupId)
                const preview = client.getQueryData<MockupPreview>(key)
                if (!preview) return false
                const ids = new Set([mockupId, ...preview.components.map((component) => component.mockup_id)])
                return !changes.some(({ id }) => ids.has(id))
            },
            retry: (count) => count < MAX_RETRIES,
        },
    )

    return { preview: data, isError }
}
