import { Skeleton } from "../ui/skeleton"

const SIDEBAR_BAR_WIDTHS = ["w-3/4", "w-1/2", "w-2/3", "w-3/5"]

export function AppShellSkeleton() {
    return (
        <div aria-busy className="flex min-h-svh bg-frame">
            <div className="flex w-60 shrink-0 flex-col gap-3 p-4 max-md:hidden">
                {SIDEBAR_BAR_WIDTHS.map((width) => (
                    <Skeleton key={width} className={`h-3 bg-band ${width}`} />
                ))}
            </div>
            <div className="m-2 flex flex-1 flex-col rounded-lg bg-panel max-md:ml-2 md:ml-0">
                <div className="flex h-12 items-center border-b px-4">
                    <Skeleton className="h-3 w-40 bg-band" />
                </div>
            </div>
        </div>
    )
}
