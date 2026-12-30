import { fn } from "storybook/test"
import preview from "../../../../../.storybook/preview"
import type { FullBoard } from "../board-context"
import { BoardProvider, createBoardUi } from "../board-ui"
import { FindBar } from "./FindBar"

type FindStoryProps = { query: string; hasMatch: boolean }

function FindStory({ query, hasMatch }: FindStoryProps) {
    const ui = createBoardUi()
    ui.set({ find: query })
    const find = { open: fn(), next: fn(), previous: fn(), close: fn(), has: () => hasMatch }
    return (
        <BoardProvider value={{ ui, find } as unknown as FullBoard}>
            <div className="@container/board relative h-40 bg-panel">
                <FindBar />
            </div>
        </BoardProvider>
    )
}

const meta = preview.meta({ title: "Blocks/Plans/FindBar", component: FindStory, args: { query: "", hasMatch: true } })

export const Empty = meta.story({})

export const Match = meta.story({ args: { query: "signal" } })

export const NoMatch = meta.story({ args: { query: "warehouse", hasMatch: false } })
