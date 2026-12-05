import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { HUES, InitialMark } from "./initial-mark"

const meta = preview.meta({
    component: InitialMark,
    title: "Components/Initial mark",
    tags: ["autodocs"],
    args: { name: "Payments", hue: "indigo" },
})

export const Default = meta.story({
    play: async ({ canvasElement }) => {
        await expect(canvasElement.querySelector("span")).toHaveTextContent("P")
    },
})

const everyHue = () => (
    <div className="flex gap-2">
        {HUES.map((hue) => (
            <InitialMark key={hue} name={hue} hue={hue} className="size-6 text-ui" />
        ))}
    </div>
)

export const EveryHue = meta.story({ render: everyHue })
