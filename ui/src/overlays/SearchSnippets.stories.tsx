import { paletteDialogClass } from "@denrei/kit/components/app/pickers"
import { Button } from "@denrei/kit/components/ui/button"
import {
    Command,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
    CommandShortcut,
} from "@denrei/kit/components/ui/command"
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@denrei/kit/components/ui/dialog"
import { KeyboardInset } from "@denrei/kit/components/ui/mobile-sheet"
import { useRef, useState } from "react"
import { Route as HomeRoute } from "@/routes/$workspace/index"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../.storybook/preview"
import type { CommandMenuItem } from "./CommandMenu"
import { groupBySection } from "./group-by-section"

type SearchHit = CommandMenuItem & { snippet?: string }

type SearchMockupProps = { query: string; hits: readonly SearchHit[] }

const titleStart: SearchHit = { id: "1", section: "Issues", title: "Refund flow", detail: "Issue · PAY-1" }

const inTitle: SearchHit = {
    id: "2",
    section: "Issues",
    title: "Show the refund date in the invoice list",
    detail: "Issue · PAY-31",
}

const byDescription: SearchHit = {
    id: "3",
    section: "Issues",
    title: "Gift cards at checkout",
    detail: "Issue · PAY-27",
    snippet: "refund goes back to the gift card, not to the bank account",
}

const byComment: SearchHit = {
    id: "4",
    section: "Issues",
    title: "Checkout totals are wrong",
    detail: "Comment · PAY-14",
    snippet: "refund twice when the customer pressed the button again",
}

const longSnippet: SearchHit = {
    id: "5",
    section: "Issues",
    title: "Payments that wait for the bank for more than three working days are never closed",
    detail: "Comment · PAY-108",
    snippet:
        "refund requests that arrive while the bank still holds the payment stay open, because the job that closes them reads only payments that the bank has already confirmed",
}

const epic: SearchHit = { id: "6", section: "Epics", title: "Refund epic", detail: "Epic · PAY" }

const page: SearchHit = { id: "7", section: "Pages", title: "Refund policy", detail: "Page · Wiki" }

function SearchMockup({ query, hits }: SearchMockupProps) {
    const [search, setSearch] = useState(query)
    const input = useRef<HTMLInputElement>(null)

    return (
        <>
            <AppAt to={HomeRoute.to} params={{ workspace: "acme" }} user={sampleUser} />
            <Dialog open>
                <DialogContent showCloseButton={false} initialFocus={input} className={paletteDialogClass}>
                    <DialogHeader className="sr-only">
                        <DialogTitle>Command menu</DialogTitle>
                        <DialogDescription>Search for a command to run</DialogDescription>
                    </DialogHeader>
                    <KeyboardInset>
                        <Command shouldFilter={false} className="max-md:mb-[var(--keyboard-inset,0px)] max-md:h-auto">
                            <DialogClose
                                render={<Button variant="ghost" size="sm" className="mt-1 mr-1 self-end md:hidden" />}
                            >
                                Cancel
                            </DialogClose>
                            <CommandInput
                                ref={input}
                                value={search}
                                onValueChange={setSearch}
                                placeholder="Type a command or search…"
                            />
                            <CommandList className="max-h-[min(420px,56vh)] scroll-py-2 px-2 py-2 max-md:min-h-0 max-md:flex-1 pointer-coarse:max-h-[calc(100svh-6rem)]">
                                {groupBySection(hits).map(([section, items]) => (
                                    <CommandGroup key={section} heading={section}>
                                        {items.map((hit) => (
                                            <SearchHitRow key={hit.id} hit={hit} />
                                        ))}
                                    </CommandGroup>
                                ))}
                            </CommandList>
                            <p role="status" className="py-6 text-center text-fg-tertiary text-ui empty:hidden">
                                {hits.length === 0 && "No results"}
                            </p>
                        </Command>
                    </KeyboardInset>
                </DialogContent>
            </Dialog>
        </>
    )
}

type SearchHitRowProps = { hit: SearchHit }

function SearchHitRow({ hit }: SearchHitRowProps) {
    return (
        <CommandItem value={hit.id} className="max-md:min-h-touch">
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-2">
                    <span className="truncate">{hit.title}</span>
                    <CommandShortcut className="shrink-0 tracking-normal">{hit.detail}</CommandShortcut>
                </span>
                {hit.snippet && (
                    <span className="truncate text-fg-tertiary text-meta group-data-selected/command-item:text-foreground">
                        {hit.snippet}
                    </span>
                )}
            </span>
        </CommandItem>
    )
}

const meta = preview.meta({
    title: "Blocks/Shell/Search snippets",
    component: SearchMockup,
    parameters: screen,
    args: { query: "refund" },
})

export const DescriptionAndComment = meta.story({ args: { hits: [byDescription, byComment] } })

export const LongSnippet = meta.story({ args: { hits: [byDescription, longSnippet] } })

export const MixedWithTitles = meta.story({
    args: { hits: [titleStart, inTitle, byDescription, byComment, longSnippet, epic, page] },
})

export const NoResults = meta.story({ args: { query: "zzqq", hits: [] } })
