import { cn } from "@denrei/kit/lib/utils"
import { Unlink } from "lucide-react"
import type { ReactNode } from "react"
import type { Reference, RenderReference } from "./types"

export type ReferenceChipProps = {
    label: string
    icon?: ReactNode
    person?: boolean
    missing?: boolean
}

export function ReferenceChip({ label, icon, person, missing }: ReferenceChipProps) {
    return (
        <span
            data-slot="reference-chip"
            className={cn(
                "mx-px inline-flex max-w-[320px] items-baseline gap-1.5 rounded-md bg-band px-1.5 align-baseline text-fg-secondary text-ui [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:translate-y-[2px]",
                person && "text-primary",
            )}
        >
            {missing ? (
                <Unlink role="img" aria-label="Missing" />
            ) : (
                icon && (
                    <span aria-hidden className="contents">
                        {icon}
                    </span>
                )
            )}
            <span className={cn("truncate", missing && "line-through")}>
                {person && "@"}
                {label}
            </span>
        </span>
    )
}

export function referenceElement(reference: Reference, renderReference: RenderReference | undefined) {
    return renderReference ? renderReference(reference) : <ReferenceChip label={reference.id} />
}
