import { Toolbar } from "@denrei/kit/components/app/chrome"
import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import { ResponsiveTabs } from "@denrei/kit/components/app/responsive"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { ListFilter } from "lucide-react"
import { memo } from "react"
import type { AppView } from "@/features/apps"
import { RELEASE_ORDER_ITEMS, RELEASE_TAB_ITEMS, type ReleasesSearch, type ReleasesView } from "./releases-search"

export type ReleasesToolbarProps = {
    search: ReleasesSearch
    apps: readonly Pick<AppView, "app_id" | "name">[]
    query: string
    onQueryChange: (query: string) => void
    onSearchChange: (next: ReleasesSearch) => void
}

export const ReleasesToolbar = memo(function ReleasesToolbar({
    search,
    apps,
    query,
    onQueryChange,
    onSearchChange,
}: ReleasesToolbarProps) {
    const view = search.state ?? "active"
    const isMobile = useIsMobile()
    const show = (next: ReleasesView) => onSearchChange({ ...search, state: next === "active" ? undefined : next })

    return (
        <Toolbar
            left={<ResponsiveTabs items={RELEASE_TAB_ITEMS} value={view} onChange={show} aria-label="Release views" />}
            search={
                <SearchField
                    label="Search releases"
                    placeholder="Search releases"
                    value={query}
                    onValueChange={onQueryChange}
                    className="w-36 max-md:w-full"
                />
            }
            right={
                <OptionsPopover
                    label="Filters"
                    icon={
                        <ListFilter
                            className={
                                search.state || search.app || (isMobile && search.orderBy) ? "text-brand" : undefined
                            }
                        />
                    }
                >
                    <OptionRow label="Status">
                        <OptionSelect label="Status" value={view} options={RELEASE_TAB_ITEMS} onChange={show} />
                    </OptionRow>
                    <OptionRow label="App">
                        <OptionSelect
                            label="App"
                            value={search.app ?? "all"}
                            options={[
                                { value: "all", label: "All" },
                                ...apps.map(({ app_id, name }) => ({ value: app_id, label: name })),
                            ]}
                            onChange={(app) => onSearchChange({ ...search, app: app === "all" ? undefined : app })}
                        />
                    </OptionRow>
                    {isMobile && view !== "trashed" && (
                        <OptionRow label="Order by">
                            <OptionSelect
                                label="Order by"
                                value={search.orderBy ?? "date"}
                                options={RELEASE_ORDER_ITEMS}
                                onChange={(order) =>
                                    onSearchChange({ ...search, orderBy: order === "date" ? undefined : order })
                                }
                            />
                        </OptionRow>
                    )}
                </OptionsPopover>
            }
        />
    )
})
