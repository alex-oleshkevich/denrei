import { Skeleton } from "../ui/skeleton"

const SIDEBAR_BAR_WIDTHS = ["w-3/4", "w-1/2", "w-2/3", "w-3/5"]
const ROWS = [1, 2, 3, 4, 5, 6, 7, 8]

export function AppShellSkeleton() {
    return (
        <div aria-busy className="flex min-h-svh bg-frame max-md:bg-panel">
            <div className="hidden w-sidebar shrink-0 flex-col gap-3 p-4 lg:flex">
                {SIDEBAR_BAR_WIDTHS.map((width) => (
                    <Skeleton key={width} className={`h-3 bg-band ${width}`} />
                ))}
            </div>
            <div className="flex flex-1 flex-col border-line-secondary bg-panel lg:border-l">
                <div className="flex h-12 items-center border-b px-4 max-md:box-content max-md:border-b-0 max-md:pt-[env(safe-area-inset-top)]">
                    <Skeleton className="h-3 w-40 bg-band" />
                </div>
                <div className="mask-b-from-0% mx-4 my-6 flex flex-col gap-7">
                    {ROWS.map((row) => (
                        <Skeleton key={row} className="h-3 bg-band" />
                    ))}
                </div>
            </div>
        </div>
    )
}
