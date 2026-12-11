import { Command, CommandDialog, CommandInput, CommandItem, CommandList } from "@denrei/kit/components/ui/command"
import { useEffect, useState } from "react"
import { PageIcon } from "./PageIcon"
import type { PageSummaryData } from "./pages-data"

export type GoToPageDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    pages: readonly PageSummaryData[]
    onQueryChange: (query: string) => void
    onSelect: (page: PageSummaryData) => void
}

export function GoToPageDialog({ open, onOpenChange, pages, onQueryChange, onSelect }: GoToPageDialogProps) {
    const [active, setActive] = useState("")

    useEffect(() => setActive(pages[0]?.page_id ?? ""), [pages])

    return (
        <CommandDialog open={open} onOpenChange={onOpenChange} title="Go to page" description="Search for a page">
            <Command shouldFilter={false} value={active} onValueChange={setActive}>
                <CommandInput placeholder="Go to page…" onValueChange={onQueryChange} />
                <CommandList className="max-h-[min(420px,56vh)] px-2 py-2">
                    {pages.length === 0 && (
                        <CommandItem value="no-pages" disabled>
                            No pages found
                        </CommandItem>
                    )}
                    {pages.map((page) => (
                        <CommandItem key={page.page_id} value={page.page_id} onSelect={() => onSelect(page)}>
                            <PageIcon icon={page.icon} />
                            <span className="truncate">{page.title || "Untitled"}</span>
                        </CommandItem>
                    ))}
                </CommandList>
            </Command>
        </CommandDialog>
    )
}
