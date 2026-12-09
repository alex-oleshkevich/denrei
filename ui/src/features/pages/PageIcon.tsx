import { FileText } from "lucide-react"

export type PageIconProps = { icon: string | null }

export function PageIcon({ icon }: PageIconProps) {
    return (
        <span aria-hidden className="grid size-5 shrink-0 place-items-center text-glyph-sm">
            {icon ?? <FileText className="size-4 text-fg-tertiary" />}
        </span>
    )
}
