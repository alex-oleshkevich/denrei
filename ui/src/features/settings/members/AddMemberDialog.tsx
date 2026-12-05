import { Check } from "lucide-react"
import { type KeyboardEvent, memo, useDeferredValue, useId, useMemo, useState } from "react"
import { DialogShell } from "@/components/app/dialog-shell"
import { type AvatarHue, Person } from "@/components/app/people"
import { SearchField } from "@/components/app/search-field"
import { Skeleton } from "@/components/ui/skeleton"

const SKELETON_ROW_IDS = ["first", "second", "third", "fourth"]

/** A user who is not yet a member of this workspace. */
export type MemberCandidate = { user_id: string; name: string; email: string; hue: AvatarHue }

export type AddMemberDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    candidates: readonly MemberCandidate[]
    isLoading?: boolean
    /** Message shown when the candidates failed to load or the add failed. */
    error?: string
    onAdd: (user_id: string) => void
}

/** Pick one existing user and add them to the workspace. */
export const AddMemberDialog = memo(function AddMemberDialog({ open, ...props }: AddMemberDialogProps) {
    // Mounted only while open, so every opening starts with an empty search and no pick.
    return open ? <AddMemberForm {...props} /> : null
})

type AddMemberFormProps = Omit<AddMemberDialogProps, "open">

function AddMemberForm({ onOpenChange, candidates, isLoading = false, error, onAdd }: AddMemberFormProps) {
    const listId = useId()
    const [query, setQuery] = useState("")
    const [pickedId, setPickedId] = useState<string>()
    const deferredQuery = useDeferredValue(query.trim().toLowerCase())
    const matches = useMemo(
        () =>
            candidates.filter(
                (c) => c.name.toLowerCase().includes(deferredQuery) || c.email.toLowerCase().includes(deferredQuery),
            ),
        [candidates, deferredQuery],
    )
    // A pick that the search has filtered out no longer counts.
    const selected = matches.find((c) => c.user_id === pickedId)?.user_id
    const showList = !isLoading && matches.length > 0
    const optionId = (user_id: string) => `${listId}-${user_id}`

    // The search field keeps focus (one Tab stop); arrows move the highlighted option, Enter submits it.
    const moveSelection = (event: KeyboardEvent) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
        event.preventDefault()
        if (matches.length === 0) return
        const step = event.key === "ArrowDown" ? 1 : -1
        const at = matches.findIndex((c) => c.user_id === selected)
        const next = matches[(at + step + matches.length) % matches.length]
        setPickedId(next?.user_id)
    }

    return (
        <DialogShell
            open
            onOpenChange={onOpenChange}
            title="Add member"
            crumb="Members"
            description="Add someone who already has an account to this workspace."
            width={480}
            onSubmit={() => selected && onAdd(selected)}
            primary={{ label: "Add member", disabled: !selected }}
        >
            {/* biome-ignore lint/a11y/noStaticElementInteractions: forwards the search field's key events */}
            <div onKeyDown={moveSelection}>
                <SearchField
                    value={query}
                    onValueChange={setQuery}
                    label="Search people"
                    placeholder="Add member…"
                    role="combobox"
                    aria-expanded={showList}
                    aria-controls={showList ? listId : undefined}
                    aria-activedescendant={selected && optionId(selected)}
                />
            </div>
            {error && (
                <p role="alert" className="text-error text-ui">
                    {error}
                </p>
            )}
            {isLoading && (
                <div className="flex flex-col gap-0.5">
                    {SKELETON_ROW_IDS.map((row_id) => (
                        <Skeleton key={row_id} className="h-item w-full" />
                    ))}
                </div>
            )}
            {!isLoading && matches.length === 0 && (
                <p className="px-2 py-6 text-center text-fg-tertiary text-ui">No people found</p>
            )}
            {showList && (
                <div
                    id={listId}
                    role="listbox"
                    aria-label="People"
                    className="flex max-h-72 flex-col gap-0.5 overflow-y-auto"
                >
                    {matches.map((candidate) => (
                        // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard picks go through the search field
                        <div
                            key={candidate.user_id}
                            id={optionId(candidate.user_id)}
                            role="option"
                            tabIndex={-1}
                            aria-selected={selected === candidate.user_id}
                            // Keep focus in the search field.
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => setPickedId(candidate.user_id)}
                            className="flex h-item w-full cursor-default items-center gap-2.5 rounded-md px-2.5 text-fg-secondary text-ui aria-selected:bg-band aria-selected:text-fg-primary hover:bg-band"
                        >
                            <span className="grid size-4 shrink-0 place-items-center">
                                <Person person={candidate} size={16} />
                            </span>
                            <span className="min-w-0 flex-1 truncate">{candidate.name}</span>
                            {selected === candidate.user_id && (
                                <Check aria-label="Selected" className="size-3.5 shrink-0 text-fg-primary" />
                            )}
                        </div>
                    ))}
                </div>
            )}
        </DialogShell>
    )
}
