---
name: list-filters
description: Use when adding or changing a filter, filters, search or sorting on a list page, "search a list", a settings list, or any screen that narrows rows by kind, status, pinned or similar, or a list page header, toolbar or tabs.
---

# List filters

Filters on a list page are one icon button that opens a popover, plus a search field, and at most five tabs for its most important filter. Copy the Issues pattern; never invent a row of toggles.

## Header, toolbar and tabs

Every list page renders `ProjectHeader` (`ui/src/features/projects/ProjectHeader.tsx`) as the shell header, with a ghost "New …" button whose text sits in `CollapsibleLabel` (it shows at 768 px and up; phones get the floating "+" from the route's `staticData.createCommand`), and puts its view controls (tabs left; search, Filters, layout, Display options right) in the kit `Toolbar` through its `toolbar` prop; never a `ViewHeader` with a string title.

A list may show its most important filter as tabs: kit `ResponsiveTabs`, at most five, one of them "All …", in the prototype's order. A tab is a preset of a URL filter param: the tabs and that filter's select in the popover render from one `<NAME>_TAB_ITEMS` array, both read `search.<param> ?? "<first tab>"` and both write the param; the default tab is the first item, omitted from the URL, and "All …" is written like any other value, so the selected tab is derived from the URL and the two never disagree. Tabs show no counts. A list whose items can be restored ends with a "Trashed" tab, which does not count toward the five.

On phones the Filters and Display buttons open titled bottom sheets (`OptionsPopover` does this), and the search field is a full-width row of its own below the tabs (`SearchField` inside the kit `Toolbar` does this): page Phone screens rule 6.

## Pieces

- Search: `SearchField` (`packages/kit/src/components/app/search-field.tsx`), text kept in local `useState` and read through `useDeferredValue(query.trim().toLowerCase())`, as in `ui/src/features/settings/members/MembersSection.tsx`. Typing never navigates.
- Filters button: `OptionsPopover` (`packages/kit/src/components/app/options-popover.tsx`) with `label="Filters"` and a `ListFilter` icon, as in `ui/src/features/issues/IssueFilters.tsx`.
- Rows inside the popover: `OptionRow`, label left, control right. One choice among many is a native `<select className={cn(inputClass, "w-auto")}>` (`inputClass` from `components/app/settings/controls`), whose first option is "All". An on/off filter is `Switch size="sm"` with an `aria-label`.
- Multi-select chips (labels): `Chip` with `aria-pressed`, as in `ui/src/features/settings/runners/LabelFilter.tsx`.
- Empty list: `EmptyState` with an icon, "No <things> yet", one sentence, and the create action as a primary `Button` (as in Issues). Lists nobody creates into (Inbox, Agent memories) omit the button. No match after filtering: `EmptyState` with "No <things> match", one sentence, and an outline "Clear filters" button. Never a bare `<p>` or custom markup; settings lists use it too. Stories cover both states.

## Declaring a filter

Filters are URL search params, one optional field each, omitted when default. Write `<feature>/<name>-search.ts` like `ui/src/features/issues/view-search.ts`: a `<Name>Search` type and `parse<Name>Search(search: Record<string, unknown>)` that whitelists every value. The route sets `validateSearch: parse<Name>Search`, reads `Route.useSearch()` and passes `onSearchChange={(next) => navigate({ search: next, replace: true })}`. The block takes `search` and `onSearchChange` props; it holds no filter state beside the search text. Apply them with one `useMemo` filter over the rows.

## Stories

On the block: default, empty list, no match (with Clear filters), one story per filter changed through the popover, long text, loading, error, dark, mobile. On the filters component: closed, open, applied, dark. Pages: loading and error through MSW.

## Never

- No tab that is not a value of a popover filter, no pill rows or checkbox rows to filter.
- No counters or badges on the button, tabs, options or groups ("Pinned 3").
- Menu and select options are text only, no leading icons.
- No filter state in `useState` when it can live in the URL, other than the search text.
