import { ReferenceChip } from "@denrei/editor"
import { Link } from "@tanstack/react-router"
import { useLinkTarget } from "@/features/issues"
import { pageLink } from "@/lib/page-path"

export type PageReferenceChipProps = {
    workspace: string
    page_id: string
    linked?: boolean
    kind?: "page" | "epic"
}

export function PageReferenceChip({ workspace, page_id, linked, kind = "page" }: PageReferenceChipProps) {
    const { target, isLoading } = useLinkTarget(workspace, page_id)

    if (isLoading) return <ReferenceChip label="Loading" />
    if (target?.kind !== kind || target.state === "trashed")
        return (
            <ReferenceChip
                label={kind === "epic" ? "Deleted epic" : "Unknown page"}
                missing
                missingHint={`This ${kind} was deleted or moved to the trash.`}
            />
        )

    const chip = <ReferenceChip label={target.title} />
    if (!linked) return chip
    if (kind === "epic")
        return (
            <Link
                to="/$workspace/projects/$key/epics/$epic_id"
                params={{ workspace, key: target.home, epic_id: page_id }}
                className="press-shrink rounded-md outline-none [@media(hover:none)]:inline-block data-press:inline-block focus-visible:ring-2 focus-visible:ring-focus"
            >
                {chip}
            </Link>
        )
    return (
        <Link
            {...pageLink(workspace, { page_id, title: target.title })}
            className="press-shrink rounded-md outline-none [@media(hover:none)]:inline-block data-press:inline-block focus-visible:ring-2 focus-visible:ring-focus"
        >
            {chip}
        </Link>
    )
}
