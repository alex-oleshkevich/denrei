import { fn } from "storybook/test"
import { ScreenAt } from "@/test/screen-story"
import preview from "../../../../../.storybook/preview"
import { CompareVariants } from "./CompareVariants"
import { actionComponent, queueMockup, queueVariant } from "./mockups-sample"

const variants = ["C", "D", "E"].map((letter) => ({
    ...queueVariant,
    mockup_id: `mockup-queue-${letter}`,
    key: `MCK-3${letter}`,
    name: `Queued actions ${letter}`,
}))

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/Compare variants",
    component: CompareVariants,
    args: { workspace: "acme", mockups: [queueMockup, queueVariant], components: [actionComponent], onChoose: fn() },
    render: (args) => (
        <ScreenAt path="/">
            <CompareVariants {...args} />
        </ScreenAt>
    ),
})

export const Default = meta.story({})

export const Many = meta.story({ args: { mockups: [queueMockup, queueVariant, ...variants] } })
