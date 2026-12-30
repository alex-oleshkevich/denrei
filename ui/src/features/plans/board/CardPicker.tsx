import { PickerInput, PickerPopover, PickerTrail, pickerItem } from "@denrei/kit/components/app/pickers/PickerList"
import { Command, CommandItem, CommandList } from "@denrei/kit/components/ui/command"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { releaseLabel } from "@/features/releases"
import { api } from "@/lib/api"
import { useDebouncedValue } from "@/lib/use-debounced-value"
import type { CardTarget } from "./board-data"

const SEARCH_DELAY_MS = 150

type SearchResults = {
    issues: { issue_id: string; key: string; title: string }[]
    epics: { epic_id: string; title: string; home: string }[]
    releases: { release_id: string; version: string; name: string | null; home: string }[]
}

const targetsIn = ({ issues, epics, releases }: SearchResults): CardTarget[] => [
    ...issues.map(({ issue_id, key, title }): CardTarget => ({ kind: "issue", target_id: issue_id, key, title })),
    ...epics.map(({ epic_id, title, home }): CardTarget => ({ kind: "epic", target_id: epic_id, key: home, title })),
    ...releases.map(
        (release): CardTarget => ({
            kind: "release",
            target_id: release.release_id,
            key: release.home,
            title: releaseLabel(release),
        }),
    ),
]

const KIND_LABELS = { issue: "Issue", epic: "Epic", release: "Release" } as const

export type CardPickerProps = {
    workspace: string
    open: boolean
    onOpenChange: (isOpen: boolean) => void
    onPick: (target: CardTarget) => void
}

export function CardPicker({ workspace, open, onOpenChange, onPick }: CardPickerProps) {
    return (
        <PickerPopover
            trigger={
                <button
                    type="button"
                    tabIndex={-1}
                    aria-label="Existing issue, epic or release"
                    className="absolute size-0 overflow-hidden"
                />
            }
            open={open}
            onOpenChange={onOpenChange}
            title="Existing issue, epic or release"
        >
            <CardOptions workspace={workspace} onPick={onPick} />
        </PickerPopover>
    )
}

function CardOptions({ workspace, onPick }: Pick<CardPickerProps, "workspace" | "onPick">) {
    const { getToken } = useAuthAdapter()
    const [text, setText] = useState("")
    const query = useDebouncedValue(text.trim(), SEARCH_DELAY_MS)
    const { data, isError, isFetching } = useQuery({
        queryKey: ["board-card-search", workspace, query],
        queryFn: () =>
            api<SearchResults>(
                "GET",
                `/api/workspaces/${encodeURIComponent(workspace)}/search?q=${encodeURIComponent(query)}`,
                undefined,
                getToken,
            ),
        enabled: query !== "",
        retry: false,
        select: targetsIn,
    })
    const message = !query
        ? "Type a title or a key."
        : isError
          ? "Could not search. Try again."
          : isFetching && !data
            ? "Searching…"
            : data?.length === 0
              ? "No results"
              : undefined

    return (
        <Command loop shouldFilter={false} className="rounded-none! bg-transparent p-0">
            <PickerInput value={text} onValueChange={setText} placeholder="Find an issue, epic or release…" />
            <CommandList className="p-1">
                {data?.map((target) => (
                    <CommandItem
                        key={target.target_id}
                        value={target.target_id}
                        onSelect={() => onPick(target)}
                        className={pickerItem}
                    >
                        <span className="shrink-0 text-fg-tertiary">
                            {target.kind === "issue" ? target.key : KIND_LABELS[target.kind]}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{target.title}</span>
                        <PickerTrail selected={false} />
                    </CommandItem>
                ))}
            </CommandList>
            {message && (
                <div role="status" className="px-3 pb-3 text-fg-tertiary text-ui">
                    {message}
                </div>
            )}
        </Command>
    )
}
