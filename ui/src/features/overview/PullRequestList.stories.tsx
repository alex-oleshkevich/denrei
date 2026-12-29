import { sampleOverview, sampleProjectNames } from "@/test/overview-samples"
import preview from "../../../.storybook/preview"
import { PullRequestList } from "./overview-blocks"

const { pull_requests } = sampleOverview()

const meta = preview.meta({
    title: "Blocks/Overview/Pull requests",
    component: PullRequestList,
    args: {
        heading: "What goes in",
        pullRequests: pull_requests,
        projectNames: sampleProjectNames,
    },
})

export const Default = meta.story({})

export const OneProject = meta.story({ args: { projectNames: undefined } })

export const LongText = meta.story({
    args: {
        pullRequests: [
            {
                pull_request_id: "pr-long",
                project_key: "MOB",
                title: "Let guests who check out without an account save their card, keep it for a year, and remove it from the receipt email",
                number: 1207,
                url: "https://github.com/acme/mobile/pull/1207",
                state: "closed",
                updated_at: "2026-12-24T10:00:00Z",
            },
        ],
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
