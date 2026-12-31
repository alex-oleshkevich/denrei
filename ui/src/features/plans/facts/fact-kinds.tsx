import { cn } from "@denrei/kit/lib/utils"
import { ChartNoAxesColumn, CircleHelp, Gavel, Lock, type LucideIcon, TriangleAlert, User } from "lucide-react"
import { FACT_KINDS, type FactKind } from "./facts-data"

type KindDisplay = { name: string; heading: string; Icon: LucideIcon; colorClass: string }

export const FACT_KIND: Record<FactKind, KindDisplay> = {
    decision: { name: "Decision", heading: "Decisions", Icon: Gavel, colorClass: "text-hue-green-solid" },
    constraint: { name: "Constraint", heading: "Constraints", Icon: Lock, colorClass: "text-hue-purple-solid" },
    user: { name: "User", heading: "Users", Icon: User, colorClass: "text-hue-pink-solid" },
    metric: { name: "Metric", heading: "Metrics", Icon: ChartNoAxesColumn, colorClass: "text-hue-teal-solid" },
    risk: { name: "Risk", heading: "Risks", Icon: TriangleAlert, colorClass: "text-hue-amber-solid" },
    question: { name: "Question", heading: "Open questions", Icon: CircleHelp, colorClass: "text-hue-blue-solid" },
}

export type FactKindIconProps = { kind: FactKind }

export function FactKindIcon({ kind }: FactKindIconProps) {
    const { Icon, colorClass } = FACT_KIND[kind]
    return <Icon aria-hidden className={cn("size-3.5 shrink-0", colorClass)} />
}

export const FACT_KIND_OPTIONS = FACT_KINDS.map((kind) => ({
    value: kind,
    label: FACT_KIND[kind].name,
    icon: <FactKindIcon kind={kind} />,
}))
