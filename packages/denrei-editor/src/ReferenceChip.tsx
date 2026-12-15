import { Tooltip, TooltipContent, TooltipTrigger } from "@denrei/kit/components/ui/tooltip"
import { cn } from "@denrei/kit/lib/utils"
import { Unlink } from "lucide-react"
import type { ReactNode } from "react"
import type { Reference, RenderReference } from "./types"

export type ReferenceChipProps = {
    label: string
    icon?: ReactNode
    person?: boolean
    missing?: boolean
    missingHint?: string
    struck?: boolean
}

export function ReferenceChip({ label, icon, person, missing, missingHint, struck }: ReferenceChipProps) {
    const chip = (
        <span
            data-slot="reference-chip"
            className={cn(
                "mx-px inline-flex max-w-[320px] items-baseline gap-1.5 rounded-md bg-band px-1.5 align-baseline text-fg-secondary text-ui [&_svg]:size-3.5 [&_svg]:shrink-0",
                person && "text-primary",
                struck && "text-fg-tertiary",
            )}
        >
            {missing ? (
                <Unlink role="img" aria-label="Missing" className="self-center" />
            ) : (
                icon && (
                    <span aria-hidden className="flex self-center">
                        {icon}
                    </span>
                )
            )}
            <span className={cn("truncate", (missing || struck) && "line-through")}>
                {person && "@"}
                {label}
            </span>
        </span>
    )
    if (!missing || !missingHint) return chip

    return (
        <Tooltip>
            <TooltipTrigger render={<span aria-description={missingHint} />}>{chip}</TooltipTrigger>
            <TooltipContent>{missingHint}</TooltipContent>
        </Tooltip>
    )
}

export function referenceElement(reference: Reference, renderReference: RenderReference | undefined) {
    return renderReference?.(reference) ?? <ReferenceChip label={reference.id} />
}
