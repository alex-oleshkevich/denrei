import preview from "../../../.storybook/preview"
import { PagePresence } from "./PagePresence"
import { samplePresence } from "./pages-sample"

const meta = preview.meta({
    title: "Blocks/Pages/PagePresence",
    component: PagePresence,
    args: { people: samplePresence },
    decorators: [
        (Story) => (
            <div className="flex justify-end">
                <Story />
            </div>
        ),
    ],
})

export const Several = meta.story({})

export const One = meta.story({ args: { people: samplePresence.slice(0, 1) } })

export const Nobody = meta.story({ args: { people: [] } })

export const LongNames = meta.story({
    name: "Long names",
    args: {
        people: [
            { id: "u6", name: "Maximiliana Alexandrova-Featherstonehaugh", hue: "pink" },
            { id: "u7", name: "Bartholomew Cholmondeley the Third", hue: "blue" },
        ],
    },
})
