import { ChartNoAxesColumn, CircleHelp, Gavel, Lock, TriangleAlert, User } from "lucide-react"
import type { ReactNode } from "react"
import type { MemoryKind } from "./memories-data"

export const MEMORY_KIND_ICON: Record<MemoryKind, ReactNode> = {
    decision: <Gavel />,
    constraint: <Lock />,
    user: <User />,
    metric: <ChartNoAxesColumn />,
    risk: <TriangleAlert />,
    question: <CircleHelp />,
}

export const MEMORY_KIND_NAME: Record<MemoryKind, string> = {
    decision: "Decision",
    constraint: "Constraint",
    user: "User",
    metric: "Metric",
    risk: "Risk",
    question: "Open question",
}

export const MEMORY_KIND_LABEL: Record<MemoryKind, string> = {
    decision: "Decisions",
    constraint: "Constraints",
    user: "Users",
    metric: "Metrics",
    risk: "Risks",
    question: "Open questions",
}
