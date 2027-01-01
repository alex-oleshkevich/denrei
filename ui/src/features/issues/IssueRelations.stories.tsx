import { SampleChange } from "@denrei/kit/components/app/agent-change-sample"
import { Toaster } from "@denrei/kit/components/ui/toast"
import { fn } from "storybook/test"
import { sampleStatuses } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueRelations } from "./IssueRelations"
import { sampleRelations } from "./relation-samples"

const meta = preview.meta({
    title: "Blocks/Issues/Issue relations",
    component: IssueRelations,
    args: { workspace: "acme", relations: sampleRelations, statuses: sampleStatuses, onRemove: fn() },
    decorators: [
        (Story) => (
            <Toaster>
                <div className="@container/panel w-full max-w-3xl">
                    <Story />
                </div>
            </Toaster>
        ),
    ],
})

export const Default = meta.story({})

export const Empty = meta.story({
    args: { relations: [] },
})

/** GIVEN remove (x) THEN the row asks its owner to remove that relation. */
export const RemovesWithTheCross = meta.story({})

export const ClosedIssuesAreMuted = meta.story({})

export const ByAnAgent = meta.story({
    render: (args) => <SampleChange>{(change) => <IssueRelations {...args} change={change} />}</SampleChange>,
})

export const DuplicatesHaveNoCross = meta.story({
    args: { relations: sampleRelations.slice(4).map((relation) => ({ ...relation, kind: "duplicates" as const })) },
})

export const LongTitles = meta.story({
    args: {
        relations: sampleRelations.map((relation) => ({
            ...relation,
            issue: { ...relation.issue, title: relation.issue.title.repeat(5) },
        })),
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const LongTitlesMobile = meta.story({ ...LongTitles.input, globals: Mobile.input.globals })
