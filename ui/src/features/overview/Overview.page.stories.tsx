import { mocked } from "storybook/test"
import { Route } from "@/routes/$workspace/index"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { type OverviewResult, sampleOverview, useOverview } from "./overview-sample"

const overview = sampleOverview()

const meta = preview.meta({
    title: "Pages/Overview/Overview",
    parameters: screen,
    render: (_args, { parameters }) => (
        <AppAt to={Route.to} params={{ workspace: "acme" }} search={parameters.search} user={sampleUser} />
    ),
})

const withOverview = (result: OverviewResult) => ({
    beforeEach() {
        mocked(useOverview).mockReturnValue(result)
    },
})

export const Default = meta.story()

export const OneProject = meta.story({ parameters: { search: { project: "SHOP" } } })

export const ReleaseDay = meta.story({ parameters: { search: { day: "release" } } })

export const ReleaseDayOneProject = meta.story({ parameters: { search: { day: "release", project: "SHOP" } } })

export const QuietDay = meta.story({ parameters: { search: { day: "quiet" } } })

export const NothingWaits = meta.story(
    withOverview({ status: "ready", overview: { ...overview, facts: { ...overview.facts, actions: [] } } }),
)

export const NoBriefing = meta.story(
    withOverview({
        status: "ready",
        overview: {
            ...overview,
            page: { ...overview.page, title: "", blocks: overview.page.blocks.filter(({ type }) => type !== "text") },
        },
    }),
)

export const Loading = meta.story(withOverview({ status: "loading" }))

export const Failed = meta.story(withOverview({ status: "failed" }))

export const NoProjects = meta.story(
    withOverview({ status: "ready", overview: { ...overview, facts: { ...overview.facts, projects: [] } } }),
)

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
