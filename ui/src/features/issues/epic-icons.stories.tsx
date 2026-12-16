import preview from "../../../.storybook/preview"
import { EPIC_STATES, EpicStateIcon } from "./epic-icons"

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
})
