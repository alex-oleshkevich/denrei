import { fn } from "storybook/test"
import { KeyboardHost } from "@/test/keyboard-host"
import { sampleUser } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { LoopList } from "./LoopList"
import { sampleLoop, sampleLoopCommands, sampleLoops } from "./loops-sample"

const MANY_LOOPS = 60

const meta = preview.meta({
    title: "Blocks/Loops/Loops list",
    component: LoopList,
    args: {
        loops: sampleLoops,
        isLoading: false,
        onRetry: fn(),
        workspace: "acme",
        viewerId: sampleUser.user_id,
        search: { owner: "all" },
        query: "",
        onClearFilters: fn(),
        onCreate: fn(),
        onOpenLoop: fn(),
        getCommands: sampleLoopCommands,
    },
    decorators: [
        (Story) => (
            <div className="@container/panel flex h-[640px] w-full flex-col">
                <KeyboardHost />
                <Story />
            </div>
        ),
    ],
})

export const AllLoops = meta.story({})

export const NoMatch = meta.story({ args: { query: "nothing like this" } })

export const YouOwnNone = meta.story({ args: { search: {}, viewerId: "someone-else" } })

export const Many = meta.story({
    args: {
        loops: Array.from({ length: MANY_LOOPS }, (_, index) =>
            sampleLoop({ loop_id: `loop-${index}`, title: `Nightly check ${index + 1}` }),
        ),
    },
})
