import { sampleOverview, sampleProjectNames } from "@/test/overview-samples"
import preview from "../../../.storybook/preview"
import { ReleaseList } from "./overview-blocks"

const { releases } = sampleOverview()

const meta = preview.meta({
    title: "Blocks/Overview/Releases",
    component: ReleaseList,
    args: {
        workspace: "acme",
        releases,
        projectNames: sampleProjectNames,
    },
    decorators: [(Story) => <div className="max-w-56">{Story()}</div>],
})

export const Default = meta.story({})

export const OneProject = meta.story({ args: { projectNames: undefined } })

export const LongText = meta.story({
    args: {
        releases: [
            {
                release_id: "release-long",
                project_key: "MOB",
                name: "The big spring release with guest checkout and saved cards",
                target_date: "2027-03-20",
                released_on: null,
            },
        ],
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
