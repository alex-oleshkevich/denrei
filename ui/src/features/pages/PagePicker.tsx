import {
    type PickerBaseProps,
    PickerList,
    type PickerOption,
    PickerPopover,
    usePickerOpen,
} from "@denrei/kit/components/app/pickers"
import { memo, useEffect, useMemo, useState } from "react"
import { SEARCH_DEBOUNCE_MS } from "@/features/issues"
import { PageIcon } from "./PageIcon"
import { type PageSummaryData, usePageSearch } from "./pages-data"

const SEARCH_MAX_LENGTH = 100

export type PagePickerProps = Pick<PickerBaseProps, "children" | "align" | "open" | "onOpenChange"> & {
    workspace: string
    onSelect: (page: PageSummaryData) => void
}

export const PagePicker = memo(function PagePicker({
    workspace,
    onSelect,
    children,
    align,
    open,
    onOpenChange,
}: PagePickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const [search, setSearch] = useState("")
    const [query, setQuery] = useState("")
    useEffect(() => {
        const timer = window.setTimeout(() => setQuery(search), SEARCH_DEBOUNCE_MS)
        return () => window.clearTimeout(timer)
    }, [search])
    const pages = usePageSearch(workspace, isOpen ? query : null)
    const options = useMemo<PickerOption[]>(
        () =>
            pages.map((page) => ({
                value: page.page_id,
                label: page.title || "Untitled",
                icon: <PageIcon icon={page.icon} />,
                meta: <span className="text-fg-tertiary">{page.home}</span>,
            })),
        [pages],
    )
    const [wasOpen, setWasOpen] = useState(false)
    if (isOpen !== wasOpen) {
        setWasOpen(isOpen)
        if (!isOpen) {
            setSearch("")
            setQuery("")
        }
    }

    return (
        <PickerPopover
            trigger={children}
            open={isOpen}
            onOpenChange={setOpen}
            align={align}
            title="Add page"
            className="w-[360px]"
        >
            <div
                className="flex min-h-0 flex-col"
                onInput={(event) => {
                    if (event.target instanceof HTMLInputElement) setSearch(event.target.value)
                }}
            >
                <PickerList
                    options={options}
                    isSelected={() => false}
                    onSelect={(page_id) => {
                        setOpen(false)
                        const page = pages.find((candidate) => candidate.page_id === page_id)
                        if (page) onSelect(page)
                    }}
                    placeholder="Add a page…"
                    emptyText="No pages found"
                    maxLength={SEARCH_MAX_LENGTH}
                    shouldFilter={false}
                />
            </div>
        </PickerPopover>
    )
})
