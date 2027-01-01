// Responsive primitives: every container-query class of the app lives here, so behavior is consistent and fixable in
// one place. They query the `@container/panel` that PanelLayout sets; outside a panel container no query matches and
// the wide layout shows.
import { Check, ChevronDown, ChevronRight, PanelRightClose, PanelRightOpen } from "lucide-react"
import { type KeyboardEvent, type ReactElement, type ReactNode, useRef, useState } from "react"
import { useIsMobile } from "../../hooks/use-is-mobile"
import { cn } from "../../lib/utils"
import { Button } from "../ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu"
import { BottomSheet } from "./bottom-sheet"
import { usePickerOpen } from "./pickers/PickerList"
import { RowMenu, type RowMenuAction } from "./row-menu"

export type RowColumnPriority = 1 | 2 | 3 | 4 | 5

export type RowColumnProps = {
    /** Higher priority = hidden sooner. p5 hides below `@7xl/panel`, p4 `@5xl`, p3 `@3xl`, p2 `@xl`, p1 `@md`. */
    priority: RowColumnPriority
    className?: string
    children: ReactNode
}

// Full class names so Tailwind can see them.
const rowColumnClass: Record<RowColumnPriority, string> = {
    5: "@max-7xl/panel:hidden",
    4: "@max-5xl/panel:hidden",
    3: "@max-3xl/panel:hidden",
    2: "@max-xl/panel:hidden",
    1: "@max-md/panel:hidden",
}

/**
 * One optional column of a list row. `display: contents` keeps the wrapped children laid out by the row itself;
 * below the panel width for its priority it is `display: none`. The title (and usually status) is never wrapped.
 */
export function RowColumn({ priority, className, children }: RowColumnProps) {
    return <span className={cn("contents", rowColumnClass[priority], className)}>{children}</span>
}

export type SplitViewProps = {
    main: ReactNode
    /** Left out, only the main pane shows: a screen that lays its aside into the main pane on phones omits it there. */
    aside?: ReactNode
    asideLabel: string
    asideFirstWhenStacked?: boolean
    asideSummary?: ReactNode
    /** Controls the phone sheet that holds the aside, so a command can open it. */
    asideOpen?: boolean
    onAsideOpenChange?: (open: boolean) => void
    storageKey: string
    fillHeight?: boolean
}

function readStored(key: string, fallback: boolean): boolean {
    try {
        const stored = localStorage.getItem(key)
        return stored === null ? fallback : stored === "1"
    } catch {
        return fallback
    }
}

export function useStoredFlag(key: string, fallback: boolean) {
    const [value, setValue] = useState(() => readStored(key, fallback))
    const toggle = () => {
        const next = !value
        setValue(next)
        try {
            localStorage.setItem(key, next ? "1" : "0")
        } catch {
            // storage unavailable (private mode): the choice lasts for this view only
        }
    }
    return [value, toggle] as const
}

export function SplitView({
    main,
    aside,
    asideLabel,
    asideFirstWhenStacked,
    asideSummary,
    asideOpen,
    onAsideOpenChange,
    storageKey,
    fillHeight,
}: SplitViewProps) {
    const [storedStackedOpen, toggleStacked] = useStoredFlag(storageKey, false)
    const [storedWideOpen, toggleWide] = useStoredFlag(`${storageKey}.wide`, true)
    const stackedOpen = storedStackedOpen
    const wideOpen = storedWideOpen
    const isMobile = useIsMobile()
    const [sheetOpen, setSheetOpen] = usePickerOpen(asideOpen, onAsideOpenChange)
    return (
        <div
            className={cn(
                "flex min-h-0 min-w-0 flex-1 @5xl/panel:flex-row flex-col @5xl/panel:overflow-hidden",
                fillHeight ? "overflow-hidden" : "overflow-auto max-md:overflow-visible",
            )}
        >
            {aside && isMobile && (
                <>
                    <button
                        type="button"
                        aria-haspopup="dialog"
                        onClick={() => setSheetOpen(true)}
                        className="press-row flex min-h-touch w-full shrink-0 items-center gap-2 border-line-secondary border-b px-4 text-left text-ui outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset"
                    >
                        <span className="shrink-0 font-medium text-fg-secondary">{asideLabel}</span>
                        {asideSummary && (
                            <span className="ml-auto flex min-w-0 items-center gap-2 truncate text-fg-tertiary">
                                {asideSummary}
                            </span>
                        )}
                        <ChevronRight
                            aria-hidden
                            className={cn("size-4 shrink-0 text-fg-tertiary", !asideSummary && "ml-auto")}
                        />
                    </button>
                    <BottomSheet open={sheetOpen} onOpenChange={setSheetOpen} title={asideLabel}>
                        <div className="pb-2">{aside}</div>
                    </BottomSheet>
                </>
            )}
            <div
                className={cn(
                    "@container/main flex min-w-0 @5xl/panel:flex-1 flex-col @5xl/panel:overflow-auto max-md:[&_[id]]:scroll-mt-[calc(var(--spacing-header)+env(safe-area-inset-top)+1rem)]",
                    fillHeight ? "min-h-0 flex-1 pt-2 @5xl/panel:pt-0" : "@5xl/panel:[scrollbar-gutter:stable]",
                )}
            >
                {main}
            </div>
            {aside && !isMobile && (
                <aside
                    aria-label={asideLabel}
                    className={cn(
                        "@container/aside relative flex shrink-0 flex-col @5xl/panel:w-[clamp(308px,23.5vw,344px)] @5xl/panel:overflow-auto",
                        !wideOpen && "@5xl/panel:w-10",
                        asideFirstWhenStacked && "@5xl/panel:order-none order-first",
                    )}
                >
                    <button
                        type="button"
                        aria-expanded={stackedOpen}
                        onClick={toggleStacked}
                        className="press-row flex @5xl/panel:hidden h-band shrink-0 items-center gap-1.5 border-line-secondary border-b px-4 font-medium text-fg-secondary text-ui outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-focus"
                    >
                        <ChevronDown className={cn("size-3.5 transition-transform", !stackedOpen && "-rotate-90")} />
                        {asideLabel}
                        {asideSummary && (
                            <span className="ml-auto flex min-w-0 items-center gap-2 text-fg-tertiary">
                                {asideSummary}
                            </span>
                        )}
                    </button>
                    <div
                        className={cn("hidden @5xl/panel:flex px-2 pt-2", wideOpen ? "justify-end" : "justify-center")}
                    >
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`${wideOpen ? "Hide" : "Show"} ${asideLabel}`}
                            title={`${wideOpen ? "Hide" : "Show"} ${asideLabel}`}
                            onClick={toggleWide}
                            className="text-fg-tertiary hover:text-fg-primary"
                        >
                            {wideOpen ? <PanelRightClose /> : <PanelRightOpen />}
                        </Button>
                    </div>
                    <div
                        tabIndex={fillHeight ? 0 : undefined}
                        className={cn(
                            "px-4 pt-2 pb-4 @5xl/panel:pt-1",
                            fillHeight &&
                                "max-h-[50dvh] overflow-auto border-line-secondary border-b outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset @5xl/panel:max-h-none @5xl/panel:border-b-0",
                            !stackedOpen && "hidden",
                            wideOpen ? !stackedOpen && "@5xl/panel:block" : "@5xl/panel:hidden",
                        )}
                    >
                        {aside}
                    </div>
                </aside>
            )}
        </div>
    )
}

export type CollapsibleLabelProps = { children: ReactNode }

export function CollapsibleLabel({ children }: CollapsibleLabelProps) {
    return <span className="@max-md/panel:sr-only">{children}</span>
}

export type TabItem<T extends string> = { value: T; label: string; icon?: ReactNode }

export type ResponsiveTabsProps<T extends string> = {
    items: readonly TabItem<T>[]
    value: T
    onChange: (value: T) => void
    "aria-label": string
}

export type TabPillsProps<T extends string> = ResponsiveTabsProps<T> & { className?: string }

const tabKeyIndex: Record<string, (current: number, count: number) => number> = {
    ArrowRight: (current, count) => (current + 1) % count,
    ArrowLeft: (current, count) => (current - 1 + count) % count,
    Home: () => 0,
    End: (_current, count) => count - 1,
}

export function TabPills<T extends string>({
    items,
    value,
    onChange,
    className,
    "aria-label": ariaLabel,
}: TabPillsProps<T>) {
    const listRef = useRef<HTMLDivElement>(null)
    const current = Math.max(
        0,
        items.findIndex((item) => item.value === value),
    )
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const next = tabKeyIndex[event.key]?.(current, items.length)
        if (next === undefined) return
        event.preventDefault()
        onChange(items[next]?.value ?? value)
        listRef.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus()
    }
    return (
        <div
            ref={listRef}
            role="tablist"
            aria-label={ariaLabel}
            onKeyDown={onKeyDown}
            className={cn("flex items-center gap-controls-1", className)}
        >
            {items.map((item, index) => {
                const selected = item.value === value
                return (
                    <button
                        key={item.value}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        tabIndex={index === current ? 0 : -1}
                        onClick={() => onChange(item.value)}
                        className={cn(
                            "press-shrink flex h-control shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 font-medium text-ui outline-none transition-colors duration-150 hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus",
                            selected
                                ? "bg-band text-fg-primary"
                                : "text-fg-tertiary hover:bg-hover hover:text-fg-secondary",
                        )}
                    >
                        {item.icon}
                        {item.label}
                    </button>
                )
            })}
        </div>
    )
}

export function ResponsiveTabs<T extends string>({
    items,
    value,
    onChange,
    "aria-label": ariaLabel,
}: ResponsiveTabsProps<T>) {
    const current = items.find((item) => item.value === value) ?? items[0]
    return (
        <>
            <TabPills
                items={items}
                value={value}
                onChange={onChange}
                aria-label={ariaLabel}
                className="@3xl/panel:flex hidden"
            />
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={
                        <button
                            type="button"
                            className="press-shrink flex @3xl/panel:hidden h-control min-w-0 items-center gap-1.5 rounded-md bg-band px-2.5 font-medium text-fg-secondary text-ui outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        />
                    }
                >
                    <span className="truncate">
                        <span className="sr-only">{ariaLabel}: </span>
                        {current?.label}
                    </span>
                    <ChevronDown className="size-3.5 shrink-0 text-fg-tertiary" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" sheetTitle={ariaLabel}>
                    {items.map((item) => (
                        <DropdownMenuItem
                            key={item.value}
                            className={cn(item.value === value && "text-fg-primary")}
                            onClick={() => onChange(item.value)}
                        >
                            {item.label}
                            {item.value === value && <Check aria-label="Selected" className="ml-auto md:hidden" />}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
        </>
    )
}

export type HeaderAction = { id: string; label: string; icon: ReactNode; render: ReactElement }

export type HeaderActionsProps = {
    primary?: ReactNode
    secondary?: readonly HeaderAction[]
    menu?: readonly RowMenuAction[]
}

export function HeaderActions({ primary, secondary = [], menu = [] }: HeaderActionsProps) {
    const folded: RowMenuAction[] = [
        ...secondary.map(({ id, label, render }) => ({ type: "link" as const, id, label, render })),
        ...(secondary.length > 0 && menu.length > 0 ? [{ type: "separator" as const, id: "folded-separator" }] : []),
        ...menu,
    ]

    return (
        <div className="flex items-center gap-controls-1">
            {folded.length > 0 && (
                <>
                    <div className="@xl/panel:flex hidden items-center gap-controls-1">
                        {secondary.map((action) => (
                            <Button
                                key={action.id}
                                variant="ghost"
                                size="icon-sm"
                                aria-label={action.label}
                                title={action.label}
                                nativeButton={false}
                                role="link"
                                render={action.render}
                                className="text-fg-tertiary hover:text-fg-primary"
                            >
                                {action.icon}
                            </Button>
                        ))}
                        {menu.length > 0 && <RowMenu getActions={() => menu} />}
                    </div>
                    <div className="@xl/panel:hidden flex">
                        <RowMenu getActions={() => folded} />
                    </div>
                </>
            )}
            {primary}
        </div>
    )
}
