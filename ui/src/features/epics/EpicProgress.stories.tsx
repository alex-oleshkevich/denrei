import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EpicProgress } from "./EpicProgress"
import { sampleEpic } from "./epics-sample"

const meta = preview.meta({
    title: "Blocks/Epics/Epic progress",
    component: EpicProgress,
    args: { epic: sampleEpic({ epic_id: "e1", title: "Offline sync" }), className: "w-64" },
})

export const InProgress = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "3 of 8 issues completed")
    },
})

export const NoIssues = meta.story({
    args: { epic: sampleEpic({ epic_id: "e1", title: "Offline sync", counted_issues: 0, completed_issues: 0 }) },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("progressbar")).toHaveAttribute(
            "aria-valuetext",
            "No issues count toward progress",
        )
    },
})
