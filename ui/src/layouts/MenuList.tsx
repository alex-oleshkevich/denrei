import { useRender } from "@base-ui/react/use-render"
import { SettingsBox } from "@denrei/kit/components/app/settings/layout"
import { cn } from "@denrei/kit/lib/utils"
import { ChevronDown, ChevronRight } from "lucide-react"
import type { ReactElement, ReactNode } from "react"

export type MenuListRow = {
    id: string
    label: ReactNode
    icon?: ReactNode
    render: ReactElement
    chevron?: "none" | "next" | "expand"
    isExpanded?: boolean
    isIndented?: boolean
}

export type MenuListSection = { id: string; heading?: string; rows: readonly MenuListRow[] }

type MenuListRowViewProps = { row: MenuListRow }

function MenuListRowView({ row }: MenuListRowViewProps) {
    const { chevron = "next", isExpanded } = row
    return useRender({
        render: row.render,
        props: {
            "aria-expanded": chevron === "expand" ? isExpanded : undefined,
            className: cn(
                "press-row flex min-h-12 w-full items-center gap-3 px-4 text-left font-medium text-fg-primary text-heading max-md:text-row outline-none transition-colors duration-150 hover:bg-band hover:duration-0 focus-visible:bg-band focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset",
                row.isIndented && "pl-12",
            ),
            children: (
                <>
                    {row.icon && (
                        <span className="flex shrink-0 items-center text-fg-tertiary [&_svg:not([class*='size-'])]:size-4">
                            {row.icon}
                        </span>
                    )}
                    <span className="min-w-0 flex-1 truncate">{row.label}</span>
                    {chevron === "next" && <ChevronRight aria-hidden className="size-4 shrink-0 text-fg-tertiary" />}
                    {chevron === "expand" && (
                        <ChevronDown
                            aria-hidden
                            className={cn("size-4 shrink-0 text-fg-tertiary", !isExpanded && "-rotate-90")}
                        />
                    )}
                </>
            ),
        },
    })
}

export type MenuListProps = { sections: readonly MenuListSection[] }

export function MenuList({ sections }: MenuListProps) {
    return (
        <div className="flex flex-col gap-6 pt-4 pb-6">
            {sections.map((section) => (
                <section key={section.id} aria-label={section.heading} className="flex flex-col">
                    {section.heading && (
                        <h2 className="px-4 pb-2 font-medium text-fg-tertiary text-meta">{section.heading}</h2>
                    )}
                    <SettingsBox className="rounded-none border-settings-line border-y shadow-none">
                        {section.rows.map((row) => (
                            <MenuListRowView key={row.id} row={row} />
                        ))}
                    </SettingsBox>
                </section>
            ))}
        </div>
    )
}
