import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Bubble, BubbleContent, BubbleGroup } from "./bubble"

const meta = preview.meta({ component: Bubble, title: "Primitives/Bubble", tags: ["autodocs"] })

const VARIANTS = ["default", "secondary", "muted", "tinted", "outline", "ghost", "destructive"] as const

export const Variants = meta.story({
    render: () => (
        <BubbleGroup>
            {VARIANTS.map((variant) => (
                <Bubble key={variant} variant={variant}>
                    <BubbleContent>{variant}</BubbleContent>
                </Bubble>
            ))}
        </BubbleGroup>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByText("tinted")).toBeVisible()
    },
})

export const AlignEnd = meta.story({
    render: () => (
        <Bubble align="end" variant="tinted">
            <BubbleContent>Aligned to the end</BubbleContent>
        </Bubble>
    ),
})

export const LongContent = meta.story({
    render: () => (
        <Bubble variant="muted">
            <BubbleContent>
                {"A long message wraps inside the bubble and never grows past its maximum width. ".repeat(6)}
            </BubbleContent>
        </Bubble>
    ),
})

export const Dark = meta.story({ ...Variants.input, globals: { theme: "dark" } })
