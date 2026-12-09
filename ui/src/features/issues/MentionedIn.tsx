import { ReferenceChip } from "@denrei/editor"
import { Link } from "@tanstack/react-router"
import { pageLink } from "@/lib/page-path"
import { useLinkedFrom } from "./links-data"

export type MentionedInProps = { workspace: string; projectId: string; issueId: string }

export function MentionedIn({ workspace, projectId, issueId }: MentionedInProps) {
    const mentions = useLinkedFrom(
        workspace,
        `projects/${projectId}/issues/${issueId}/mentioned-in`,
        `mentioned-in:${issueId}`,
    )

    if (!mentions?.issues.length && !mentions?.pages.length) return null
    return (
        <section aria-label="Mentioned in" className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-ui">
            <h3 className="text-fg-tertiary">Mentioned in</h3>
            {mentions.issues.map((issue) => (
                <Link
                    key={issue.issue_id}
                    to="/$workspace/issue/$key"
                    params={{ workspace, key: issue.key }}
                    className="min-w-0 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                    <ReferenceChip label={`${issue.key} ${issue.title}`} />
                </Link>
            ))}
            {mentions.pages.map((page) => (
                <Link
                    key={page.page_id}
                    {...pageLink(workspace, { ...page, is_index: false })}
                    className="min-w-0 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                    <ReferenceChip label={page.title} />
                </Link>
            ))}
        </section>
    )
}
