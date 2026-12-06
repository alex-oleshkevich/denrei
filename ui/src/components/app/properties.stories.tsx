import { Bug, CircleDot, Flag } from "lucide-react"
import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Person } from "./people"
import { PropGroup, PropRow } from "./properties"

const meta = preview.meta({
    title: "Components/Property rows",
    tags: ["autodocs"],
    component: PropGroup,
    args: { title: "Properties", children: null },
    render: (args) => (
        <div className="w-64 p-2">
            <PropGroup {...args}>
                <PropRow icon={<CircleDot />}>In Progress</PropRow>
                <PropRow icon={<Flag />}>High</PropRow>
                <PropRow icon={<Bug />}>Bug</PropRow>
                <PropRow icon={<Person person={{ name: "Ada Lovelace", hue: "indigo" }} size={16} />}>
                    Ada Lovelace
                </PropRow>
            </PropGroup>
        </div>
    ),
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("heading", { name: "Properties" })).toBeVisible()
        await expect(canvas.getByRole("button", { name: /High/ })).toBeVisible()
    },
})

export const LongValue = meta.story({
    render: () => (
        <div className="w-64 p-2">
            <PropGroup title="Properties">
                <PropRow icon={<Person person={{ name: "Max", hue: "indigo" }} size={16} />}>
                    Maximilian Alexander Featherstonehaugh-Cholmondeley the Third
                </PropRow>
            </PropGroup>
        </div>
    ),
})

export const Dark = meta.story({ ...Default.input, globals: { theme: "dark" } })
