import { ReferenceChip } from "@denrei/editor"
import { Link } from "@tanstack/react-router"
import { useLinkTarget } from "@/features/issues"
import { pageLink } from "@/lib/page-path"

export type PageReferenceChipProps = {
    workspace: string
    page_id: string
    linked?: boolean
}

export function PageReferenceChip({ workspace, page_id, linked }: PageReferenceChipProps) {
    const { target, isLoading } = useLinkTarget(workspace, page_id)

    if (isLoading) return <ReferenceChip label="Loading" />
    if (target?.kind !== "page" || target.state === "trashed") return <ReferenceChip label="Unknown page" missing />

    const chip = <ReferenceChip label={target.title} />
    if (!linked) return chip
    return (
        <Link
            {...pageLink(workspace, { page_id, title: target.title, home: target.home, is_index: false })}
            className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
            {chip}
        </Link>
    )
}
