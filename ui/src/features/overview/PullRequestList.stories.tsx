import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { sampleOverview } from "./overview-sample"
import { PullRequestList } from "./work-blocks"

const { pull_requests, projects } = sampleOverview().facts

const meta = preview.meta({
    title: "Blocks/Overview/Pull requests",
    component: PullRequestList,
    args: {
        heading: "What goes in",
        pullRequests: pull_requests,
        projectNames: Object.fromEntries(projects.map(({ key, name }) => [key, name])),
        onOpenPullRequest: fn(),
    },
})

export const Default = meta.story({})

export const OneProject = meta.story({ args: { projectNames: undefined } })

export const LongText = meta.story({
    args: {
        pullRequests: [
            {
                pull_request_id: "pr-long",
                project_key: "SHOP",
                name: "Let guests who check out without an account save their card, keep it for a year, and remove it from the receipt email",
                number: 1207,
                state: "Being tested",
            },
        ],
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
