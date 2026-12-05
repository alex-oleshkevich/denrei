import preview from "../../../.storybook/preview"
import { Skeleton } from "./skeleton"

const meta = preview.meta({ component: Skeleton, title: "Primitives/Skeleton", tags: ["autodocs"] })

export const Rows = meta.story({
    render: () => (
        <div className="flex max-w-xl flex-col gap-2" aria-busy="true">
            <span className="sr-only">Loading issues</span>
            {[0, 1, 2].map((row) => (
                <div key={row} className="flex h-10 items-center gap-3">
                    <Skeleton className="size-4 rounded-full" />
                    <Skeleton className="h-3 flex-1" />
                    <Skeleton className="h-3 w-16" />
                </div>
            ))}
        </div>
    ),
})
