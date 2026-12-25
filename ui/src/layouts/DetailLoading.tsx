import type { BreadcrumbItem } from "@denrei/kit/components/app/chrome"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { ShellHeader } from "./PanelLayout"

export type DetailLoadingProps = {
    label: string
    /** The parents that are known before the page loads. */
    parents?: readonly BreadcrumbItem[]
    phoneTitle?: string
}

/** The placeholder of a detail screen: a title and two lines of text. */
export function DetailLoading({ label, parents = [], phoneTitle }: DetailLoadingProps) {
    return (
        <>
            <ShellHeader crumbs={[...parents, { label: <Skeleton className="h-4 w-40" /> }]} phoneTitle={phoneTitle} />
            <div role="status" aria-label={label} className="doc-column flex flex-col gap-3 pt-8 max-md:pt-4">
                <Skeleton className="h-8 w-2/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-1/2" />
            </div>
        </>
    )
}
