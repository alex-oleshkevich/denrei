import { Toolbar } from "@denrei/kit/components/app/chrome"
import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import { ResponsiveTabs } from "@denrei/kit/components/app/responsive"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { ListFilter } from "lucide-react"
import { memo } from "react"
import { RELEASE_TAB_ITEMS, type ReleasesSearch, type ReleasesView } from "./releases-search"

export type ReleasesToolbarProps = {
    search: ReleasesSearch
    query: string
    onQueryChange: (query: string) => void
    onSearchChange: (next: ReleasesSearch) => void
}

export const ReleasesToolbar = memo(function ReleasesToolbar({
    search,
    query,
    onQueryChange,
    onSearchChange,
}: ReleasesToolbarProps) {
    const view = search.state ?? "all"
    const show = (next: ReleasesView) => onSearchChange({ state: next === "all" ? undefined : next })

    return (
        <Toolbar
            left={<ResponsiveTabs items={RELEASE_TAB_ITEMS} value={view} onChange={show} aria-label="Release views" />}
            right={
                <>
                    <SearchField
                        label="Search releases"
                        placeholder="Search releases"
                        value={query}
                        onValueChange={onQueryChange}
                        className="w-36"
                    />
                    <OptionsPopover
                        label="Filters"
                        icon={<ListFilter className={search.state ? "text-brand" : undefined} />}
                    >
                        <OptionRow label="Status">
                            <OptionSelect label="Status" value={view} options={RELEASE_TAB_ITEMS} onChange={show} />
                        </OptionRow>
                    </OptionsPopover>
                </>
            }
        />
    )
})
