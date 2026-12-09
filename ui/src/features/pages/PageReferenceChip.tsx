import { ReferenceChip } from "@denrei/editor"
import { Link } from "@tanstack/react-router"
import { pageLink } from "@/lib/page-path"
import { usePage } from "./pages-data"

export type PageReferenceChipProps = {
    workspace: string
    page_id: string
    linked?: boolean
}

export function PageReferenceChip({ workspace, page_id, linked }: PageReferenceChipProps) {
    const { page, isLoading } = usePage(workspace, page_id)

    if (isLoading) return <ReferenceChip label="Loading" />
    if (!page || page.deleted_at) return <ReferenceChip label="Unknown page" missing />

    const chip = <ReferenceChip label={page.title} />
    if (!linked) return chip
    return (
        <Link
            {...pageLink(workspace, page)}
            className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
            {chip}
        </Link>
    )
}
