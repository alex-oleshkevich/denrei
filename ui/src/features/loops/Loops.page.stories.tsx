import { delay, HttpResponse, http } from "msw"
import { useState } from "react"
import { fn } from "storybook/test"
import { sampleUser } from "@/test/sample-data"
import { ScreenAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { LoopsPage, type LoopsPageProps } from "./LoopsPage"
import { mockLoops, sampleLoops } from "./loops-sample"
import type { LoopsSearch } from "./loops-search"

const LOOPS_URL = "/api/workspaces/:slug/loops"

function Stateful({ search: initial, onSearchChange, ...props }: LoopsPageProps) {
    const [search, setSearch] = useState<LoopsSearch>(initial)
    return (
        <LoopsPage
            {...props}
            search={search}
            onSearchChange={(next) => {
                setSearch(next)
                onSearchChange(next)
            }}
        />
    )
}

const meta = preview.meta({
    title: "Pages/Loops/Loops",
    component: LoopsPage,
    args: {
        workspace: "acme",
        viewer: { user_id: sampleUser.user_id, role: "owner" },
        search: {},
        onSearchChange: fn(),
    },
    parameters: screen,
    render: (args) => (
        <ScreenAt path="/acme/loops">
            <Stateful {...args} />
        </ScreenAt>
    ),
    beforeEach({ msw }) {
        msw.use(...mockLoops(sampleLoops))
    },
})

export const Default = meta.story({})

export const Empty = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockLoops([]))
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(LOOPS_URL, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(LOOPS_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})
