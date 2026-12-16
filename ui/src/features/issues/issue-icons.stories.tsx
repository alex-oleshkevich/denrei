import { sampleStatuses } from "@/test/sample-data"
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
})

export const StartedSteps = meta.story({
    render: () => (
        <div className="flex gap-4 p-4">
            {sampleStatuses
                .filter((status) => status.category === "started")
                .sort((a, b) => a.sort_order - b.sort_order)
                .map((status) => (
                    <StatusIcon key={status.status_id} status={status} />
                ))}
        </div>
    ),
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
})

export const Type = meta.story({
    render: () => (
        <div className="flex gap-4 p-4">
            <TypeIcon type="bug" />
            <TypeIcon type="task" />
        </div>
    ),
})
