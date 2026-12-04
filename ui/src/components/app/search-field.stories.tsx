import { useState } from "react"
import { expect } from "storybook/test"
import { INTERACTION_BUDGET_MS, p95ToFrameReady, typeInto } from "@/test/perf"
import preview from "../../../.storybook/preview"
import { SearchField } from "./search-field"

/** Settings search: the settings-control fill, full width of its column. Escape clears. */
const meta = preview.meta({
    component: SearchField,
    args: { label: "Search settings", placeholder: "Search…", value: "", onValueChange: () => {} },
    render: function Render(args) {
        const [value, setValue] = useState(args.value)
        return (
            <div className="w-72">
                <SearchField {...args} value={value} onValueChange={setValue} />
            </div>
        )
    },
})

export const Default = meta.story()

export const Filled = meta.story({
    args: { value: "members" },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Search settings" }), "{Escape}")
        await expect(canvas.getByRole("textbox", { name: "Search settings" })).toHaveValue("")
    },
})

/** A keystroke shows within one 120 Hz frame. */
export const PerfTyping = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const search = await canvas.findByRole<HTMLInputElement>("textbox", { name: "Search settings" })
        const p95 = await p95ToFrameReady({ run: () => typeInto(search, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
