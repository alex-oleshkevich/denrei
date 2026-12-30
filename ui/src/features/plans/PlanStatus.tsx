import { StatusIcon, type StatusIconData } from "@/features/issues"

const DRAFT: StatusIconData = { name: "Draft", category: "backlog" }
const CREATED: StatusIconData = { name: "Created", category: "completed" }

export type PlanStatusProps = { isCreated: boolean }

export function PlanStatus({ isCreated }: PlanStatusProps) {
    const status = isCreated ? CREATED : DRAFT
    return (
        <span className="flex shrink-0 items-center gap-1.5 text-fg-secondary text-meta">
            <span aria-hidden className="flex">
                <StatusIcon status={status} />
            </span>
            {status.name}
        </span>
    )
}
