import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { ScratchpadStatus } from "./ScratchpadStatus"

const meta = preview.meta({
    title: "Blocks/Plans/Scratchpad status",
    component: ScratchpadStatus,
    args: { state: "saved", isTooLong: false, onRetry: fn() },
    decorators: [
        (Story) => (
            <div className="flex items-center gap-1">
                <Story />
            </div>
        ),
    ],
})

export const Saved = meta.story({})

export const Saving = meta.story({ args: { state: "saving" } })

export const NotSaved = meta.story({ args: { state: "failed" } })

export const TooLong = meta.story({ args: { state: "failed", isTooLong: true } })
