import { PickerList, type PickerOption, PickerPopover } from "@denrei/kit/components/app/pickers"
import { Button } from "@denrei/kit/components/ui/button"
import { useNavigate } from "@tanstack/react-router"
import { ChevronDown } from "lucide-react"
import { memo, useState } from "react"
import { pageLink } from "@/lib/page-path"
import { groupByParent } from "./page-tree"
import { type PageCrumbData, useHomePages } from "./pages-data"

export type PageCrumbMenuProps = {
    workspace: string
    project_id: string | null
    crumb: PageCrumbData
    isCurrent: boolean
    selectedId: string
}

const titleOf = (title: string) => title || "Untitled"

type CrumbOptionsProps = PageCrumbMenuProps & { onPick: (page: PageCrumbData) => void }

function CrumbOptions({ workspace, project_id, crumb, isCurrent, selectedId, onPick }: CrumbOptionsProps) {
    const { pages, isLoading } = useHomePages(workspace, project_id, false)
    const groups = groupByParent(pages)
    const option = (page: PageCrumbData, group: string): PickerOption => ({
        value: page.page_id,
        label: titleOf(page.title),
        group,
    })
    const subpages = (groups.get(crumb.page_id) ?? []).map((page) => option(page, "Subpages"))
    const parent = pages.find((page) => page.page_id === crumb.page_id)?.parent_id ?? null
    const parentTitle = pages.find((page) => page.page_id === parent)?.title
    const siblingGroup = parent ? `In ${titleOf(parentTitle ?? "")}` : "Top-level pages"
    const options = isCurrent
        ? [...(groups.get(parent) ?? []).map((page) => option(page, siblingGroup)), ...subpages]
        : [option(crumb, ""), ...subpages]
    const byId = new Map([crumb, ...pages].map((page) => [page.page_id, page]))
    return (
        <PickerList
            options={options}
            isSelected={(page_id) => page_id === selectedId}
            onSelect={(page_id) => {
                const picked = byId.get(page_id)
                if (picked) onPick(picked)
            }}
            placeholder="Jump to page…"
            emptyText={isLoading ? "Loading…" : "No pages found"}
        />
    )
}

export const PageCrumbMenu = memo(function PageCrumbMenu(props: PageCrumbMenuProps) {
    const { workspace, crumb, isCurrent } = props
    const navigate = useNavigate()
    const [open, setOpen] = useState(false)
    const title = titleOf(crumb.title)
    return (
        <PickerPopover
            open={open}
            onOpenChange={setOpen}
            className="w-[280px]"
            trigger={
                <Button
                    variant="ghost"
                    size="sm"
                    aria-label={isCurrent ? `${title}: pages nearby` : `${title}: open or pick a subpage`}
                    className="min-w-0 max-w-full shrink px-1.5 font-normal text-fg-tertiary data-popup-open:bg-band data-popup-open:text-fg-primary"
                >
                    {crumb.icon && (
                        <span data-crumb-icon className="text-glyph-sm">
                            {crumb.icon}
                        </span>
                    )}
                    <span className="truncate">{title}</span>
                    {isCurrent && <ChevronDown aria-hidden className="size-3 shrink-0 text-fg-tertiary" />}
                </Button>
            }
        >
            {open && (
                <CrumbOptions
                    {...props}
                    onPick={(picked) => {
                        setOpen(false)
                        navigate(pageLink(workspace, picked))
                    }}
                />
            )}
        </PickerPopover>
    )
})
