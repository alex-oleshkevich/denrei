import { ChartNoAxesColumn, CircleHelp, Gavel, Lock, TriangleAlert, User } from "lucide-react"
import type { ReactNode } from "react"
import type { FactKind } from "./facts-data"

export const FACT_KIND_ICON: Record<FactKind, ReactNode> = {
    decision: <Gavel />,
    constraint: <Lock />,
    user: <User />,
    metric: <ChartNoAxesColumn />,
    risk: <TriangleAlert />,
    question: <CircleHelp />,
}

export const FACT_KIND_NAME: Record<FactKind, string> = {
    decision: "Decision",
    constraint: "Constraint",
    user: "User",
    metric: "Metric",
    risk: "Risk",
    question: "Open question",
}

export const FACT_KIND_LABEL: Record<FactKind, string> = {
    decision: "Decisions",
    constraint: "Constraints",
    user: "Users",
    metric: "Metrics",
    risk: "Risks",
    question: "Open questions",
}
