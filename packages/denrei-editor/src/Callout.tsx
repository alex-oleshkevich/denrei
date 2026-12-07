import { Button } from "@denrei/kit/components/ui/button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@denrei/kit/components/ui/dropdown-menu"
import { Info, Lightbulb, OctagonAlert, TriangleAlert } from "lucide-react"
import { memo, type ReactNode } from "react"
import { CALLOUT_KINDS, type CalloutKind } from "./syntax"

const KINDS: Record<CalloutKind, { label: string; icon: ReactNode; tone: string }> = {
    note: { label: "Note", icon: <Info />, tone: "bg-hue-blue-solid/10 text-hue-blue-solid" },
    tip: { label: "Tip", icon: <Lightbulb />, tone: "bg-hue-green-solid/10 text-hue-green-solid" },
    warning: { label: "Warning", icon: <TriangleAlert />, tone: "bg-hue-amber-solid/10 text-hue-amber-solid" },
    caution: { label: "Caution", icon: <OctagonAlert />, tone: "bg-error/10 text-error" },
}

const KindMenu = memo(function KindMenu({
    kind,
    onKindChange,
}: {
    kind: CalloutKind
    onKindChange: (kind: CalloutKind) => void
}) {
    const { label, icon } = KINDS[kind]

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Callout type: ${label}`}
                        title="Change callout type"
                        className="size-6 text-inherit"
                    />
                }
            >
                {icon}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-auto min-w-32">
                {CALLOUT_KINDS.map((option) => (
                    <DropdownMenuItem key={option} onClick={() => onKindChange(option)}>
                        {KINDS[option].label}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    )
})

export type CalloutProps = {
    kind: CalloutKind
    onKindChange?: (kind: CalloutKind) => void
    children: ReactNode
}

export function Callout({ kind, onKindChange, children }: CalloutProps) {
    const { label, icon, tone } = KINDS[kind]
    const marker = <span className="grid size-6 place-items-center [&_svg]:size-4">{icon}</span>

    return (
        <div data-slot="callout" data-kind={kind} className={`flex items-start gap-3 rounded-card px-4 py-3 ${tone}`}>
            <div contentEditable={false} className="flex h-lh shrink-0 items-center">
                {onKindChange ? (
                    <KindMenu kind={kind} onKindChange={onKindChange} />
                ) : (
                    <span role="img" aria-label={label}>
                        {marker}
                    </span>
                )}
            </div>
            <div className="min-w-0 flex-1 text-fg-primary [&_:is(p,ul,ol,blockquote):first-child]:mt-0 [&_:is(p,ul,ol,blockquote):last-child]:mb-0">{children}</div>
        </div>
    )
}
