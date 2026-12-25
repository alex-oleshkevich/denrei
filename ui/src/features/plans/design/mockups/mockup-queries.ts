import { type UseQueryResult, useQueryClient } from "@tanstack/react-query"
import { useAuthAdapter } from "@/auth/adapter"
import { api } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"
import { planPath } from "../../plans-data"
import type { Mockup } from "../design-types"
import {
    isMissing,
    MOCKUPS_MODEL,
    type MockupSummary,
    type MockupVersionSummary,
    type MockupVersionView,
    type MockupView,
    mockupPath,
    mockupRequests,
    mockupsPath,
    planScope,
    rowsOf,
    VERSIONS_MODEL,
} from "./mockup-cache"

const MAX_RETRIES = 2

const stateOf = (
    { isLoading, isError, refetch }: Pick<UseQueryResult, "isLoading" | "isError" | "refetch">,
    what: string,
) => ({
    isLoading,
    error: isError ? `Could not load ${what}. Try again.` : undefined,
    retry: () => void refetch(),
})

/** Between two saves the server still has the older screen. */
function useSettled(slug: string, mockups: () => readonly { mockup_id: string }[]) {
    return () => Promise.all(mockups().map(({ mockup_id }) => mockupRequests.settled(`${slug}:${mockup_id}`)))
}

/** The screens of a plan, and the components of its project. */
export function useMockups(slug: string, { planId }: { planId: string }) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const scope = planScope(planId)
    const settled = useSettled(
        slug,
        () => queryClient.getQueryData<Mockup[]>(workspaceQueryKey(slug, MOCKUPS_MODEL, scope)) ?? [],
    )
    const query = useLiveFetch(slug, MOCKUPS_MODEL, scope, async () => {
        await settled()
        return api<Mockup[]>("GET", `${planPath(slug, planId)}/mockups`, undefined, getToken)
    })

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
    const queryClient = useQueryClient()
    const queryKey = workspaceQueryKey(slug, MOCKUPS_MODEL, key)
    const settled = useSettled(slug, () => rowsOf(queryClient.getQueryData<MockupView>(queryKey)))
    const query = useLiveFetch(
        slug,
        MOCKUPS_MODEL,
        key,
        async () => {
            await settled()
            return api<MockupView>("GET", mockupPath(slug, key), undefined, getToken)
        },
        { retry: (count, error) => !isMissing(error) && count < MAX_RETRIES },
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
