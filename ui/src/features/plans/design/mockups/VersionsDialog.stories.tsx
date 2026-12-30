import { delay, HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { mockPlanDesign } from "@/test/plan-design-handlers"
import { ScreenAt } from "@/test/screen-story"
import preview from "../../../../../.storybook/preview"
import { dispatcherMockup, queueMockup } from "./mockups-sample"
import { VersionsDialog } from "./VersionsDialog"

const VERSIONS_URL = "/api/workspaces/:slug/mockups/:mockup_ref/versions"

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/Versions dialog",
    component: VersionsDialog,
    args: {
        workspace: "acme",
        mockup: queueMockup,
        onSaveVersion: fn(async () => undefined),
        onRestore: fn(),
        onClose: fn(),
    },
    render: (args) => (
        <ScreenAt path="/">
            <VersionsDialog {...args} />
        </ScreenAt>
    ),
    beforeEach({ msw }) {
        msw.use(...mockPlanDesign())
    },
})

export const Default = meta.story({})

export const Empty = meta.story({ args: { mockup: dispatcherMockup } })

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(VERSIONS_URL, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(VERSIONS_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})
