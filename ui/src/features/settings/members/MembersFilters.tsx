import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { ListFilter } from "lucide-react"
import { memo } from "react"
import { MEMBER_STATUSES, type MemberSearch } from "./member-search"
import type { MemberStatus } from "./roles"

const STATUS_OPTIONS = [
    { value: "all", label: "All" },
    ...MEMBER_STATUSES.map((status) => ({ value: status, label: status[0]?.toUpperCase() + status.slice(1) })),
]

export type MembersFiltersProps = {
    search: MemberSearch
    onSearchChange: (next: MemberSearch) => void
}

export const MembersFilters = memo(function MembersFilters({ search, onSearchChange }: MembersFiltersProps) {
    return (
        <OptionsPopover label="Filters" icon={<ListFilter />}>
            <OptionRow label="Status">
                <OptionSelect
                    label="Status"
                    value={search.status ?? "all"}
                    options={STATUS_OPTIONS}
                    onChange={(status) =>
                        onSearchChange({ ...search, status: status === "all" ? undefined : (status as MemberStatus) })
                    }
                />
            </OptionRow>
        </OptionsPopover>
    )
})
