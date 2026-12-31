import { type ReactNode, useState } from "react"
import { Button } from "../ui/button"
import type { AgentChange } from "./agent-change"

type SampleChangeProps = { isRemoval?: boolean; children: (change: AgentChange) => ReactNode }

function JustChanged({ isRemoval, children }: SampleChangeProps) {
    const [change] = useState<AgentChange>(() => ({
        agent: { name: "Assistant", hue: "blue", agent: true },
        at: performance.now(),
        isRemoval,
    }))
    return children(change)
}

/** For stories: gives `children` a change an agent made just now. "Replay" mounts them again. */
export function SampleChange(props: SampleChangeProps) {
    const [times, setTimes] = useState(0)
    return (
        <div className="flex flex-col items-start gap-2">
            <div className="w-full">
                <JustChanged key={times} {...props} />
            </div>
            <Button variant="ghost" size="sm" onClick={() => setTimes(times + 1)}>
                Replay
            </Button>
        </div>
    )
}
