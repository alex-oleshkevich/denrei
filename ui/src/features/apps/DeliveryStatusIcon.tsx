import { cn } from "@denrei/kit/lib/utils"
import { CircleX } from "lucide-react"
import { StatusIcon } from "@/features/issues"

export type DeliveryCategory = "pending" | "active" | "live" | "failed"

export type DeliveryStatus = {
    delivery_status_id: string
    name: string
    category: DeliveryCategory
    startedFill?: number
}

const ICON_CATEGORY = { pending: "unstarted", active: "started", live: "completed" } as const

export type DeliveryStatusIconProps = { status: DeliveryStatus; className?: string }

export function DeliveryStatusIcon({ status, className }: DeliveryStatusIconProps) {
    const { name, category, startedFill } = status
    if (category === "failed")
        return <CircleX role="img" aria-label={name} className={cn("size-3.5 shrink-0 text-error", className)} />
    return <StatusIcon status={{ name, category: ICON_CATEGORY[category], startedFill }} className={className} />
}
