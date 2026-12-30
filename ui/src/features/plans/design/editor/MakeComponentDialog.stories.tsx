import { fn } from "storybook/test"
import preview from "../../../../../.storybook/preview"
import { actionComponent, queueMockup } from "../mockups/mockups-sample"
import { longTexts } from "./design-sample"
import { MakeComponentDialog } from "./MakeComponentDialog"
import { copyPiece } from "./part-changes"

const pieceIn = (parts: typeof queueMockup.content.parts, part_id: string) => copyPiece(parts ?? {}, part_id)

const meta = preview.meta({
    title: "Blocks/Plans/Design/MakeComponentDialog",
    component: MakeComponentDialog,
    args: {
        piece: pieceIn(queueMockup.content.parts, "bar"),
        components: [actionComponent],
        onMake: async () => {},
        onClose: fn(),
    },
})

export const Open = meta.story({})

export const LongText = meta.story({ args: { piece: pieceIn(longTexts[0]?.content.parts ?? null, "body") } })
