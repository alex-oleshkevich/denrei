import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Link } from "@tanstack/react-router"
import { ShellHeader } from "@/layouts/PanelLayout"

export type PagesNotFoundProps = { workspace: string }

export function PagesNotFound({ workspace }: PagesNotFoundProps) {
    return (
        <>
            <ShellHeader crumbs={[{ label: "Page not found" }]} />
            <NotFoundState line="Page not found" home={<Link to="/$workspace/inbox" params={{ workspace }} />} />
        </>
    )
}

export function PagesLoading() {
    return (
        <>
            <ShellHeader crumbs={[{ label: <Skeleton className="h-4 w-40" /> }]} />
            <div role="status" aria-label="Loading page" className="flex flex-col gap-3 px-10 pt-8">
                <Skeleton className="h-8 w-2/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-1/2" />
            </div>
        </>
    )
}
