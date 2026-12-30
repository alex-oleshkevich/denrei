import { fn } from "storybook/test"
import preview from "../../../../../.storybook/preview"
import type { Mockup } from "../design-types"
import { sampleMockups } from "../mockups/mockups-sample"
import { goneComponents, longTexts } from "./design-sample"
import type { Selected } from "./editor-state"
import { OptionsPanel } from "./OptionsPanel"
import { PanelStory } from "./panel-story"

const optionsOf = (mockups: readonly Mockup[], selected?: Selected) => () => (
    <PanelStory mockups={mockups} selected={selected}>
        <OptionsPanel
            mockups={mockups}
            components={mockups.filter(({ kind }) => kind === "component")}
            theme="light"
            onThemeChange={fn()}
            getActions={() => [{ id: "delete", label: "Delete part", destructive: true, onSelect: fn() }]}
            onAdd={fn()}
            onEditComponent={fn()}
        />
    </PanelStory>
)

const meta = preview.meta({ title: "Blocks/Plans/Design/OptionsPanel", component: OptionsPanel })

export const NothingSelected = meta.story({ render: optionsOf(sampleMockups) })

export const Screen = meta.story({ render: optionsOf(sampleMockups, { mockup_id: "mockup-queue", part_id: null }) })

export const HtmlScreen = meta.story({ render: optionsOf(sampleMockups, { mockup_id: "mockup-map", part_id: null }) })

export const Stack = meta.story({ render: optionsOf(goneComponents, { mockup_id: "mockup-gone", part_id: "body" }) })

export const Part = meta.story({ render: optionsOf(sampleMockups, { mockup_id: "mockup-queue", part_id: "retry" }) })

export const OwnComponent = meta.story({
    render: optionsOf(sampleMockups, { mockup_id: "mockup-queue", part_id: "action-2" }),
})

export const UnknownPart = meta.story({
    render: optionsOf(goneComponents, { mockup_id: "mockup-gone", part_id: "carousel" }),
})

export const UnknownValue = meta.story({
    render: optionsOf(goneComponents, { mockup_id: "mockup-gone", part_id: "button" }),
})

export const LongText = meta.story({ render: optionsOf(longTexts, { mockup_id: "mockup-long", part_id: "title" }) })
