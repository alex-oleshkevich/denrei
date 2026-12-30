import { toast } from "@denrei/kit/components/ui/toast"
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query"
import { useAuthAdapter } from "@/auth/adapter"
import type { ProjectAccess } from "@/features/projects"
import { api, apiErrorMessage } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"

const LOG_REFRESH_MS = 5000

type WebhookEventGroup = { label: string; allLabel: string; events: { name: string; label: string }[] }

const group = (label: string, allLabel: string, events: [name: string, label: string][]): WebhookEventGroup => ({
    label,
    allLabel,
    events: events.map(([name, eventLabel]) => ({ name, label: eventLabel })),
})

export const WEBHOOK_EVENT_GROUPS: readonly WebhookEventGroup[] = [
    group("Issues", "All issue events", [
        ["issue.created", "Issue created"],
        ["issue.deleted", "Issue deleted"],
        ["issue.restored", "Issue restored"],
        ["issue.status_changed", "Issue status changed"],
        ["issue.assignee_changed", "Issue assignee changed"],
        ["issue.delegate_changed", "Issue delegate changed"],
        ["issue.title_changed", "Issue title changed"],
        ["issue.description_changed", "Issue description changed"],
        ["issue.type_changed", "Issue type changed"],
        ["issue.priority_changed", "Issue priority changed"],
        ["issue.reporter_changed", "Issue reporter changed"],
        ["issue.parent_changed", "Issue parent changed"],
        ["issue.epic_changed", "Issue epic changed"],
        ["issue.release_changed", "Issue release changed"],
        ["issue.apps_changed", "Issue apps changed"],
    ]),
    group("Issue parts", "All issue part events", [
        ["label.added", "Label added"],
        ["label.removed", "Label removed"],
        ["relation.added", "Relation added"],
        ["relation.removed", "Relation removed"],
        ["criterion.added", "Criterion added"],
        ["criterion.edited", "Criterion edited"],
        ["criterion.marked", "Criterion marked"],
        ["criterion.removed", "Criterion removed"],
        ["attachment.added", "Attachment added"],
        ["attachment.changed", "Attachment changed"],
        ["attachment.removed", "Attachment removed"],
        ["pull_request.opened", "Pull request opened"],
        ["pull_request.approved", "Pull request approved"],
        ["pull_request.merged", "Pull request merged"],
        ["pull_request.closed", "Pull request closed"],
        ["pull_request.reopened", "Pull request reopened"],
        ["pull_request.ci_passed", "Pull request checks passed"],
        ["pull_request.ci_failed", "Pull request checks failed"],
        ["pull_request.reviewed", "Pull request reviewed"],
    ]),
    group("Comments", "All comment events", [
        ["comment.created", "Comment created"],
        ["comment.edited", "Comment edited"],
        ["comment.deleted", "Comment deleted"],
        ["comment.restored", "Comment restored"],
    ]),
    group("Epics", "All epic events", [
        ["epic.created", "Epic created"],
        ["epic.deleted", "Epic deleted"],
        ["epic.restored", "Epic restored"],
        ["epic.title_changed", "Epic title changed"],
        ["epic.description_changed", "Epic description changed"],
        ["epic.lead_changed", "Epic lead changed"],
        ["epic.start_date_changed", "Epic start date changed"],
        ["epic.target_date_changed", "Epic target date changed"],
        ["epic.hue_changed", "Epic color changed"],
        ["epic.page_added", "Epic page added"],
        ["epic.page_removed", "Epic page removed"],
    ]),
    group("Releases", "All release events", [
        ["release.created", "Release created"],
        ["release.deleted", "Release deleted"],
        ["release.restored", "Release restored"],
        ["release.released", "Release released"],
        ["release.notes_updated", "Release notes updated"],
        ["release.version_changed", "Release version changed"],
        ["release.name_changed", "Release name changed"],
        ["release.target_date_changed", "Release target date changed"],
        ["release.apps_changed", "Release apps changed"],
        ["release.status_changed", "Release status changed"],
        ["release.issues_added", "Issues added to a release"],
        ["release.issues_removed", "Issues removed from a release"],
        ["release.delivery_changed", "App delivery status changed"],
    ]),
    group("Pages", "All page events", [
        ["page.created", "Page created"],
        ["page.deleted", "Page deleted"],
        ["page.restored", "Page restored"],
        ["page.moved", "Page moved"],
        ["page.title_changed", "Page title changed"],
        ["page.icon_changed", "Page icon changed"],
        ["page.body_changed", "Page body changed"],
    ]),
    group("Environments", "All environment events", [
        ["environment.deleted", "Environment deleted"],
        ["deployment.started", "Deployment started"],
        ["deployment.succeeded", "Deployment succeeded"],
        ["deployment.failed", "Deployment failed"],
    ]),
]

/** Every event, also the ones that Denrei adds later. */
export const ALL_EVENTS = "*"

const EVENT_LABELS = new Map([
    ["webhook.test", "Test event"],
    ...WEBHOOK_EVENT_GROUPS.flatMap((eventGroup) =>
        eventGroup.events.map(({ name, label }) => [name, label] as [string, string]),
    ),
])

export const eventLabel = (name: string) => EVENT_LABELS.get(name) ?? name

export type Webhook = {
    webhook_id: string
    name: string
    url: string
    events: string[]
    project_ids: ProjectAccess
    is_enabled: boolean
    failing_since: string | null
    /** Why Denrei turned it off; null when it is on or a person turned it off. */
    disabled_reason: string | null
}

export type NewWebhook = Pick<Webhook, "name" | "url" | "events" | "project_ids">

export type WebhookDeliveryState = "queued" | "delivered" | "failed"

export type WebhookDelivery = {
    delivery_id: string
    event: string
    state: WebhookDeliveryState
    attempts: number
    http_status: number | null
    error: string | null
    created_at: string
    last_attempt_at: string | null
}

type DeliveryPage = { items: WebhookDelivery[]; page: { next_cursor: string | null } }

// Each PATCH waits for the previous one of the same webhook, so an older request never lands after a newer one.
const pendingPatches = new Map<string, Promise<Webhook>>()

export const showError = (error: unknown) => toast.add({ title: apiErrorMessage(error), type: "error" })

const webhooksPath = (slug: string) => `/api/workspaces/${encodeURIComponent(slug)}/webhooks`

export function useWebhooks(slug: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const base = webhooksPath(slug)
    const queryKey = workspaceQueryKey(slug, "webhooks", "")
    const query = useLiveFetch(slug, "webhooks", "", () => api<Webhook[]>("GET", base, undefined, getToken))

    const setWebhooks = (update: (webhooks: Webhook[]) => Webhook[]) =>
        queryClient.setQueryData<Webhook[]>(queryKey, (webhooks) => webhooks && update(webhooks))
    const setWebhook = (webhook: Webhook) =>
        setWebhooks((webhooks) =>
            webhooks.map((current) => (current.webhook_id === webhook.webhook_id ? webhook : current)),
        )
    const change = (webhook: Webhook, patch: Partial<Webhook>) => {
        setWebhook({ ...webhook, ...patch })
        const path = `${base}/${webhook.webhook_id}`
        const previous = pendingPatches.get(path) ?? Promise.resolve(webhook)
        const request = previous.then((confirmed) =>
            api<Webhook>("PATCH", path, patch, getToken).catch((error) => {
                showError(error)
                return confirmed
            }),
        )
        pendingPatches.set(path, request)
        request.then((saved) => {
            if (pendingPatches.get(path) !== request) return
            pendingPatches.delete(path)
            setWebhook(saved)
        })
    }
    const refreshDeliveries = (webhook: Webhook) =>
        queryClient.invalidateQueries({ queryKey: workspaceQueryKey(slug, "webhook_deliveries", webhook.webhook_id) })

    return {
        webhooks: query.data ?? [],
        isLoading: query.isLoading,
        error: query.isError ? apiErrorMessage(query.error) : undefined,
        onRetry: () => void query.refetch(),
        // The secret goes back to the caller only, never into the query cache.
        create: async (input: NewWebhook) => {
            const { secret, ...webhook } = await api<Webhook & { secret: string }>("POST", base, input, getToken)
            setWebhooks((webhooks) => [
                ...webhooks.filter((current) => current.webhook_id !== webhook.webhook_id),
                webhook,
            ])
            void queryClient.invalidateQueries({ queryKey })
            return { webhook_id: webhook.webhook_id, secret }
        },
        edit: async (webhook: Webhook, input: NewWebhook) =>
            setWebhook(await api<Webhook>("PATCH", `${base}/${webhook.webhook_id}`, input, getToken)),
        replaceSecret: async (webhook: Webhook) =>
            (await api<{ secret: string }>("POST", `${base}/${webhook.webhook_id}/secret`, undefined, getToken)).secret,
        sendTest: (webhook: Webhook) =>
            void api("POST", `${base}/${webhook.webhook_id}/test`, undefined, getToken).then(() => {
                toast.add({ title: `Sent a test event to ${webhook.name}` })
                void refreshDeliveries(webhook)
            }, showError),
        resend: (webhook: Webhook, delivery_id: string) =>
            void api(
                "POST",
                `${base}/${webhook.webhook_id}/deliveries/${delivery_id}/resend`,
                undefined,
                getToken,
            ).then(() => {
                toast.add({ title: "Sending again" })
                void refreshDeliveries(webhook)
            }, showError),
        remove: (webhook: Webhook) =>
            void api("DELETE", `${base}/${webhook.webhook_id}`, undefined, getToken).then(() => {
                setWebhooks((webhooks) => webhooks.filter((current) => current.webhook_id !== webhook.webhook_id))
                toast.add({ title: `Deleted ${webhook.name}` })
            }, showError),
        setEnabled: (webhook: Webhook, is_enabled: boolean) =>
            change(webhook, { is_enabled, ...(is_enabled && { failing_since: null, disabled_reason: null }) }),
    }
}

export type Webhooks = ReturnType<typeof useWebhooks>

export function useWebhookDeliveries(slug: string, webhook_id: string) {
    const { getToken } = useAuthAdapter()
    const path = `${webhooksPath(slug)}/${webhook_id}/deliveries`
    const query = useInfiniteQuery({
        queryKey: workspaceQueryKey(slug, "webhook_deliveries", webhook_id),
        queryFn: ({ pageParam }) =>
            api<DeliveryPage>(
                "GET",
                pageParam ? `${path}?cursor=${encodeURIComponent(pageParam)}` : path,
                undefined,
                getToken,
            ),
        initialPageParam: "",
        getNextPageParam: (last) => last.page.next_cursor,
        refetchInterval: LOG_REFRESH_MS,
    })

    return {
        deliveries: query.data?.pages.flatMap((page) => page.items) ?? [],
        isLoading: query.isLoading,
        error: query.isError ? apiErrorMessage(query.error) : undefined,
        onRetry: () => void query.refetch(),
        hasMore: query.hasNextPage,
        isLoadingMore: query.isFetchingNextPage,
        onShowMore: () => void query.fetchNextPage(),
    }
}

export function useWebhookDelivery(slug: string, webhook_id: string, delivery_id: string) {
    const { getToken } = useAuthAdapter()
    const path = `${webhooksPath(slug)}/${webhook_id}/deliveries/${delivery_id}`
    const query = useQuery({
        queryKey: [...workspaceQueryKey(slug, "webhook_deliveries", webhook_id), delivery_id],
        queryFn: () => api<WebhookDelivery & { body: string | null }>("GET", path, undefined, getToken),
        refetchInterval: LOG_REFRESH_MS,
    })

    return {
        delivery: query.data,
        isLoading: query.isLoading,
        error: query.isError ? apiErrorMessage(query.error) : undefined,
        onRetry: () => void query.refetch(),
    }
}
