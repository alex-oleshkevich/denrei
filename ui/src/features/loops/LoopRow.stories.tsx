import { List } from "@denrei/kit/components/app/list"
import preview from "../../../.storybook/preview"
import { LoopColumnsHeader, LoopRow } from "./LoopRow"
import { readOnlyLoopCommands, sampleLoop, sampleLoopCommands, sampleLoops } from "./loops-sample"

const meta = preview.meta({
    title: "Blocks/Loops/Loop row",
    component: LoopRow,
    args: {
        loop: sampleLoop(),
        workspace: "acme",
        focused: false,
        getCommands: sampleLoopCommands,
    },
    decorators: [
        (Story) => (
            <div className="@container/panel w-full">
                <LoopColumnsHeader />
                <List aria-label="Loops">
                    <Story />
                </List>
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const Off = meta.story({ args: { loop: sampleLoop({ enabled: false, next_run_at: null }) } })

export const LastRunFailed = meta.story({ args: { loop: sampleLoops[1] } })

export const Running = meta.story({ args: { loop: sampleLoops[2] } })

export const NeverRun = meta.story({ args: { loop: sampleLoops[3] } })

export const LongTitle = meta.story({ args: { loop: sampleLoops[4] } })

export const Focused = meta.story({ args: { focused: true } })

export const RunBlocked = meta.story({ args: { loop: sampleLoops[2], focused: true } })

export const ReadOnly = meta.story({ args: { getCommands: readOnlyLoopCommands, focused: true } })

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
