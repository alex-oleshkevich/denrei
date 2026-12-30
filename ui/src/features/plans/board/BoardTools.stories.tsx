import { fn } from "storybook/test"
import type { BoardTool } from "@/commands/plan-board-commands"
import preview from "../../../../.storybook/preview"
import type { FullBoard } from "./board-context"
import { BoardProvider, createBoardUi } from "./board-ui"
import { ToolRail } from "./ToolRail"

type ToolsProps = { tool: BoardTool; width: number }

/** Below 576 px all tools are behind one button. */
function Tools({ tool, width }: ToolsProps) {
    return (
        <BoardProvider value={{ ui: createBoardUi() } as FullBoard}>
            <div className="@container/board relative h-[560px] bg-panel" style={{ width }}>
                <ToolRail
                    tool={tool}
                    pickTool={fn()}
                    addImage={fn()}
                    addCard={fn()}
                    addScreen={fn()}
                    addMockup={fn()}
                />
            </div>
        </BoardProvider>
    )
}

const WIDE = 720
const NARROW = 343

const meta = preview.meta({
    title: "Blocks/Plans/BoardTools",
    component: Tools,
    args: { tool: "select", width: WIDE },
})

export const Wide = meta.story({})

export const ShapePicked = meta.story({ args: { tool: "decision" } })

export const PenPicked = meta.story({ args: { tool: "pen" } })

export const Narrow = meta.story({ args: { width: NARROW } })

export const NarrowPenPicked = meta.story({ args: { width: NARROW, tool: "pen" } })
