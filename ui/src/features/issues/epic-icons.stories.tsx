import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EPIC_STATE_LABEL, EPIC_STATES, EpicStateIcon } from "./epic-icons"

const meta = preview.meta({
    title: "Blocks/Issues/Epic icons",
    tags: ["autodocs"],
})

export const States = meta.story({
    render: () => (
        <div className="flex gap-4 p-4">
            {EPIC_STATES.map((state) => (
                <EpicStateIcon key={state} state={state} />
            ))}
        </div>
    ),
    play: async ({ canvas }) => {
        for (const state of EPIC_STATES)
            await expect(canvas.getByRole("img", { name: EPIC_STATE_LABEL[state] })).toBeVisible()
    },
})
