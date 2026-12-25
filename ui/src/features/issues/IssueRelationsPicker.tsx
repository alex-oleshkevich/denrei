import {
    type PickerBaseProps,
    PickerList,
    type PickerOption,
    PickerPopover,
    usePickerOpen,
} from "@denrei/kit/components/app/pickers"
import { memo, useEffect, useMemo, useRef, useState } from "react"
import { useIssueSearch } from "./relations-data"

const SEARCH_MAX_LENGTH = 100

export type IssueRelationsPickerProps = PickerBaseProps & {
    workspace: string
    excludedIds: readonly string[]
    placeholder: string
    onSelect: (issue_id: string) => void
}

export const IssueRelationsPicker = memo(function IssueRelationsPicker({
    workspace,
    excludedIds,
    placeholder,
    onSelect,
    children,
    open,
    onOpenChange,
    align,
    side,
    title,
}: IssueRelationsPickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const [search, setSearch] = useState("")
    const { issues: found, isLoading, isError } = useIssueSearch(workspace, search, isOpen)
    const options = useMemo<PickerOption[]>(
        () =>
            found
                .filter((issue) => !excludedIds.includes(issue.issue_id))
                .map((issue) => ({ value: issue.issue_id, label: `${issue.key} ${issue.title}` })),
        [found, excludedIds],
    )
    const list = useRef<HTMLDivElement>(null)

    useEffect(() => {
        if (found.length === 0) return
        list.current?.querySelector("[cmdk-item]")?.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }))
    }, [found])

    useEffect(() => {
        if (!isOpen) setSearch("")
    }, [isOpen])

    return (
        <PickerPopover
            trigger={children}
            open={isOpen}
            onOpenChange={setOpen}
            align={align}
            side={side}
            title={title}
            className="w-[360px]"
        >
            <div
                ref={list}
                className="flex min-h-0 flex-col"
                onInput={(event) => {
                    if (event.target instanceof HTMLInputElement) setSearch(event.target.value)
                }}
            >
                <PickerList
                    options={options}
                    isSelected={() => false}
                    onSelect={(issue_id) => {
                        setOpen(false)
                        onSelect(issue_id)
                    }}
                    placeholder={placeholder}
                    emptyText={isError ? "Could not search issues" : isLoading ? "Searching…" : "No issues found"}
                    maxLength={SEARCH_MAX_LENGTH}
                    shouldFilter={false}
                />
            </div>
        </PickerPopover>
    )
})
