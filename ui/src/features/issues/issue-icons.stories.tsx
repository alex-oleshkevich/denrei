import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PRIORITY_LABELS, PriorityIcon, StatusIcon, TypeIcon } from "./issue-icons"
import type { StatusCategory } from "./issues-data"

const categories: StatusCategory[] = ["backlog", "unstarted", "started", "completed", "canceled", "duplicate"]

const meta = preview.meta({
    title: "Blocks/Issues/Issue icons",
    tags: ["autodocs"],
})

export const Status = meta.story({
    render: () => (
        <div className="flex gap-4 p-4">
            {categories.map((category) => (
                <StatusIcon key={category} status={{ name: category, category }} />
            ))}
        </div>
    ),
    play: async ({ canvas }) => {
        for (const category of categories) await expect(canvas.getByRole("img", { name: category })).toBeVisible()
    },
})

export const NoStatus = meta.story({
    render: () => (
        <div className="p-4">
            <StatusIcon status={undefined} />
        </div>
    ),
})

export const Priority = meta.story({
    render: () => (
        <div className="flex gap-4 p-4">
            {PRIORITY_LABELS.map((label, priority) => (
                <PriorityIcon key={label} priority={priority} />
            ))}
        </div>
    ),
    play: async ({ canvas }) => {
        for (const label of PRIORITY_LABELS) await expect(canvas.getByRole("img", { name: label })).toBeVisible()
    },
})

export const Type = meta.story({
    render: () => (
        <div className="flex gap-4 p-4">
            <TypeIcon type="bug" />
            <TypeIcon type="task" />
        </div>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("img", { name: "Bug" })).toBeVisible()
        await expect(canvas.getByRole("img", { name: "Task" })).toBeVisible()
    },
})
