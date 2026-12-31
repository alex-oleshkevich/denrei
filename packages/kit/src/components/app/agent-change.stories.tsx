import { Circle, CircleCheck } from "lucide-react"
import { useState } from "react"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { type AgentChange, ChangeItem } from "./agent-change"
import { SampleChange } from "./agent-change-sample"
import { LabelPill } from "./pills"
import { ItemRow, PropRow } from "./properties"

type ReplayProps = { byAgent: boolean }

/** Press the button to replay the change; reload the story to reset. */
function Replay({ byAgent }: ReplayProps) {
    const [changed, setChanged] = useState<{ times: number; change?: AgentChange }>({ times: 0 })
    const isDone = changed.times % 2 === 1
    const { change } = changed
    const replay = () =>
        setChanged(({ times }) => ({
            times: times + 1,
            change: byAgent
                ? { agent: { name: "Assistant", hue: "blue", agent: true }, at: performance.now() }
                : undefined,
        }))

    return (
        <div className="flex w-80 flex-col items-start gap-2">
            <PropRow
                label="Status"
                icon={isDone ? <CircleCheck /> : <Circle />}
                change={change}
                changeValue={isDone ? "done" : "todo"}
            >
                {isDone ? "In Review" : "In Progress"}
            </PropRow>
            <ItemRow
                change={change}
                changeValue={isDone ? "passed" : "open"}
                indicator={
                    <ChangeItem key={String(isDone)} change={change}>
                        {isDone ? <CircleCheck className="size-4" /> : <Circle className="size-3.5" />}
                    </ChangeItem>
                }
                text="The release note is posted."
            />
            {isDone && (
                <ChangeItem change={change}>
                    <LabelPill name="release" hue="green" />
                </ChangeItem>
            )}
            <Button onClick={replay}>Change</Button>
        </div>
    )
}

const meta = preview.meta({
    title: "Components/AgentChange",
    tags: ["autodocs"],
    component: Replay,
    args: { byAgent: true },
})

export const ByAnAgent = meta.story({})

export const ByAPerson = meta.story({ args: { byAgent: false } })

export const LeavingItem = meta.story({
    render: () => (
        <SampleChange isRemoval>
            {(change) => (
                <div className="flex w-80 flex-col items-start gap-2">
                    <ChangeItem isLeaving>
                        <LabelPill name="draft" hue="blue" />
                    </ChangeItem>
                    <ItemRow
                        change={change}
                        isLeaving
                        indicator={<Circle className="size-3.5" />}
                        text="A criterion that the agent removed."
                    />
                </div>
            )}
        </SampleChange>
    ),
})
