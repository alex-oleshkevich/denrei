import preview from "../../../.storybook/preview"
import { Separator } from "./separator"

const meta = preview.meta({ component: Separator, title: "Primitives/Separator", tags: ["autodocs"] })

export const Horizontal = meta.story({
    render: () => (
        <div className="flex max-w-md flex-col gap-2">
            <p>Above</p>
            <Separator />
            <p>Below</p>
        </div>
    ),
})

export const Vertical = meta.story({
    render: () => (
        <div className="flex h-8 items-center gap-2">
            <span>Issues</span>
            <Separator orientation="vertical" />
            <span>Epics</span>
        </div>
    ),
})
