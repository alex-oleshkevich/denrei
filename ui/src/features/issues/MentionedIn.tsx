import { ReferenceChip } from "@denrei/editor"
import { Link } from "@tanstack/react-router"
import { useAuthAdapter } from "@/auth/adapter"
import { api } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"

type MentioningIssue = { issue_id: string; key: string; title: string }

export type MentionedInProps = { workspace: string; projectId: string; issueId: string }

export function MentionedIn({ workspace, projectId, issueId }: MentionedInProps) {
    const { getToken } = useAuthAdapter()
    const { data } = useLiveFetch(workspace, "issues", `mentioned-in:${issueId}`, () =>
        api<{ issues: MentioningIssue[] }>(
            "GET",
            `/api/workspaces/${encodeURIComponent(workspace)}/projects/${projectId}/issues/${issueId}/mentioned-in`,
            undefined,
            getToken,
        ),
    )

    const issues = data?.issues
    if (!issues?.length) return null
    return (
        <section aria-label="Mentioned in" className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-ui">
            <h3 className="text-fg-tertiary">Mentioned in</h3>
            {issues.map((issue) => (
                <Link
                    key={issue.issue_id}
                    to="/$workspace/issue/$key"
                    params={{ workspace, key: issue.key }}
                    className="min-w-0 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                    <ReferenceChip label={`${issue.key} ${issue.title}`} />
                </Link>
            ))}
        </section>
    )
}
