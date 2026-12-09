---
name: list-filters
description: Use when adding or changing a filter, filters, search or sorting on a list page, "search a list", a settings list, or any screen that narrows rows by kind, status, pinned or similar.
---

# List filters

Filters on a list page are one icon button that opens a popover, plus a search field. Copy the Issues pattern; never invent a tab strip or a row of toggles.

## Pieces

- Search: `SearchField` (`packages/kit/src/components/app/search-field.tsx`), text kept in local `useState` and read through `useDeferredValue(query.trim().toLowerCase())`, as in `ui/src/features/settings/members/MembersSection.tsx`. Typing never navigates.
- Filters button: `Popover` + `Button variant="ghost" size="icon"` with a lucide icon and `aria-label="Filters"`, as in `ui/src/features/issues/DisplayOptions.tsx`. Reference: `ui/src/features/settings/memories/MemoryFilters.tsx`.
- Rows inside the popover: a `h-prop` row, label left, control right. One choice among many is a native `<select className={cn(inputClass, "w-auto")}>` (`inputClass` from `components/app/settings/controls`), whose first option is "All". An on/off filter is `Switch size="sm"` with an `aria-label`.
- Multi-select chips (labels): `Chip` with `aria-pressed`, as in `ui/src/features/settings/runners/LabelFilter.tsx`.
- Empty result: `EmptyState` with a "Clear filters" `Button variant="outline"` as `action`; "No <things> yet" is a separate state for an empty list.

## Declaring a filter

Filters are URL search params, one optional field each, omitted when default. Write `<feature>/<name>-search.ts` like `ui/src/features/issues/view-search.ts`: a `<Name>Search` type and `parse<Name>Search(search: Record<string, unknown>)` that whitelists every value. The route sets `validateSearch: parse<Name>Search`, reads `Route.useSearch()` and passes `onSearchChange={(next) => navigate({ search: next, replace: true })}`. The block takes `search` and `onSearchChange` props; it holds no filter state beside the search text. Apply them with one `useMemo` filter over the rows.

## Stories

On the block: default, empty list, no match (with Clear filters), one story per filter changed through the popover, long text, loading, error, dark, mobile. On the filters component: closed, open, applied, dark. Pages: loading and error through MSW.

## Never

- No custom tab strips, pill rows or checkbox rows to filter; use the popover.
- No counters or badges on the button, options or groups ("Pinned 3").
- Menu and select options are text only, no leading icons.
- No filter state in `useState` when it can live in the URL, other than the search text.
