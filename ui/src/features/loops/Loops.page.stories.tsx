import { delay, HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { sampleUser } from "@/test/sample-data"
import { ScreenAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { LoopsPage, type LoopsPageProps } from "./LoopsPage"
import { mockLoops, sampleLoops, useSearchState } from "./loops-sample"

const LOOPS_URL = "/api/workspaces/:slug/loops"

function Stateful(props: LoopsPageProps) {
    return <LoopsPage {...props} {...useSearchState(props)} />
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

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
