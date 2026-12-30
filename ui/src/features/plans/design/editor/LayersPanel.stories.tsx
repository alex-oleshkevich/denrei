import { fn } from "storybook/test"
import preview from "../../../../../.storybook/preview"
import type { Mockup } from "../design-types"
import { sampleMockups } from "../mockups/mockups-sample"
import { goneComponents, largeDesign, longTexts } from "./design-sample"
import type { Selected } from "./editor-state"
import { LayersPanel } from "./LayersPanel"
import { PanelStory } from "./panel-story"

const layersOf = (mockups: readonly Mockup[], selected?: Selected) => () => (
    <PanelStory mockups={mockups} selected={selected}>
        <LayersPanel
            mockups={mockups.filter(({ kind }) => kind === "screen")}
            components={mockups.filter(({ kind }) => kind === "component")}
            getActions={() => [{ id: "delete", label: "Delete part", destructive: true, onSelect: fn() }]}
            onEdit={fn()}
        />
    </PanelStory>
)

const meta = preview.meta({ title: "Blocks/Plans/Design/LayersPanel", component: LayersPanel })

export const Screens = meta.story({ render: layersOf(sampleMockups) })

export const PartSelected = meta.story({
    render: layersOf(sampleMockups, { mockup_id: "mockup-queue", part_id: "action-2" }),
})

export const ManyParts = meta.story({ render: layersOf(largeDesign) })

export const LongText = meta.story({ render: layersOf(longTexts, { mockup_id: "mockup-long", part_id: "row" }) })

export const UnknownParts = meta.story({
    render: layersOf(goneComponents, { mockup_id: "mockup-gone", part_id: "carousel" }),
})
