import { fn } from "storybook/test"
import { sampleUser } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { LoopList } from "./LoopList"
import { readOnlyLoopCommands, sampleLoop, sampleLoopCommands, sampleLoops } from "./loops-sample"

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
                <Story />
            </div>
        ),
    ],
})

export const AllLoops = meta.story({})

export const MyLoops = meta.story({ args: { search: {} } })

export const OnlyOn = meta.story({ args: { search: { owner: "all", status: "on" } } })

export const OnlyOff = meta.story({ args: { search: { owner: "all", status: "off" } } })

export const Searching = meta.story({ args: { query: "release" } })

export const NoMatch = meta.story({ args: { query: "nothing like this" } })

export const YouOwnNone = meta.story({ args: { search: {}, viewerId: "someone-else" } })

export const Empty = meta.story({ args: { loops: [] } })

export const Loading = meta.story({ args: { loops: [], isLoading: true } })

export const LoadError = meta.story({ args: { loops: [], error: "Could not load loops. Try again." } })

export const MemberReadOnly = meta.story({ args: { getCommands: readOnlyLoopCommands } })

export const Many = meta.story({
    args: {
        loops: Array.from({ length: MANY_LOOPS }, (_, index) =>
            sampleLoop({ loop_id: `loop-${index}`, title: `Nightly check ${index + 1}` }),
        ),
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
