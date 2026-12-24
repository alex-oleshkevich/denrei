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

export const LastRunFailed = meta.story({ args: { loop: sampleLoops[1] } })

export const Running = meta.story({ args: { loop: sampleLoops[2] } })

export const RunnerOffline = meta.story({
    args: {
        loop: sampleLoop({
            last_run: {
                session_id: "session-3",
                status: "running",
                started_at: "2026-12-22T08:00:00Z",
                is_runner_offline: true,
            },
        }),
    },
})

export const NeverRun = meta.story({ args: { loop: sampleLoops[3] } })

export const LongTitle = meta.story({ args: { loop: sampleLoops[4] } })

export const Focused = meta.story({ args: { focused: true } })

export const ReadOnly = meta.story({ args: { getCommands: readOnlyLoopCommands } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
