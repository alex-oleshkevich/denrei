import { fn } from "storybook/test"
import preview from "../../../../../.storybook/preview"
import { actionComponent } from "../mockups/mockups-sample"
import { ComponentsPanel } from "./ComponentsPanel"
import { longTexts } from "./design-sample"
import { PanelStory } from "./panel-story"

const meta = preview.meta({
    title: "Blocks/Plans/Design/ComponentsPanel",
    component: ComponentsPanel,
    args: { components: [actionComponent], onAdd: fn(), onEditComponent: fn() },
    decorators: [
        (Story) => (
            <PanelStory mockups={[]}>
                <Story />
            </PanelStory>
        ),
    ],
})

export const OwnComponents = meta.story({})

export const NoOwnComponents = meta.story({ args: { components: [] } })

export const LongName = meta.story({ args: { components: longTexts.filter(({ kind }) => kind === "component") } })
