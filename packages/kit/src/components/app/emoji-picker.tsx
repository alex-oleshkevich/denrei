import { EmojiPicker as Frimousse } from "frimousse"
import { SmilePlus } from "lucide-react"
import { type ComponentProps, memo, useState } from "react"
import { useIsMobile } from "../../hooks/use-is-mobile"
import { useAfterPaint } from "../../lib/use-after-paint"
import { cn } from "../../lib/utils"
import { Button } from "../ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import { Skeleton } from "../ui/skeleton"
import { resolveEmojiData } from "./emoji-data"

const preloadEmojiData = () => void resolveEmojiData()

const COLUMNS = 8
const PHONE_COLUMNS = 6
const SKELETON_ROWS = 7
const SKELETON_CELL_IDS = Array.from({ length: COLUMNS * SKELETON_ROWS }, (_, cell) => `cell-${cell}`)

const listComponents: ComponentProps<typeof Frimousse.List>["components"] = {
    Row: ({ "aria-rowindex": rowIndex, ...props }) => (
        <div {...props} {...(rowIndex ? { "aria-rowindex": rowIndex } : {})} />
    ),
    CategoryHeader: ({ category, ...props }) => (
        <div {...props} className="bg-popover px-1 py-1 font-medium text-fg-tertiary text-meta max-md:px-2">
            {category.label}
        </div>
    ),
    Emoji: ({ emoji, "aria-colindex": columnIndex = 0, ...props }) => (
        <button
            {...props}
            {...{ "aria-colindex": columnIndex + 1 }}
            className="press-shrink grid h-item w-[12.5%] shrink-0 place-items-center rounded-md text-glyph-md data-active:bg-band max-md:w-1/6"
        >
            {emoji.emoji}
        </button>
    ),
}

type EmojiGridProps = {
    onEmojiSelect: (emoji: string) => void
    searchLabel: string
    emptyLabel: string
    loadingLabel: string
}

const EmojiSkeleton = ({ label, columns }: { label: string; columns: number }) => (
    <div
        role="status"
        aria-label={label}
        className="grid animate-pulse grid-cols-8 gap-0.5 max-md:grid-cols-6 max-md:gap-0"
    >
        {SKELETON_CELL_IDS.slice(0, columns * SKELETON_ROWS).map((id) => (
            <Skeleton key={id} className="size-item animate-none max-md:w-full" />
        ))}
    </div>
)

function EmojiGrid({ onEmojiSelect, searchLabel, emptyLabel, loadingLabel }: EmojiGridProps) {
    const columns = useIsMobile() ? PHONE_COLUMNS : COLUMNS
    const listReady = useAfterPaint()
    return (
        <Frimousse.Root
            columns={columns}
            resolveEmojiData={resolveEmojiData}
            onEmojiSelect={({ emoji }) => onEmojiSelect(emoji)}
            className="flex flex-col gap-1"
        >
            <Frimousse.Search
                aria-label={searchLabel}
                placeholder={searchLabel}
                className="h-control w-full max-md:h-touch rounded-md bg-band px-2 text-ui text-fg-primary outline-none placeholder:text-fg-tertiary focus-visible:ring-2 focus-visible:ring-focus"
            />
            <Frimousse.Viewport tabIndex={0} className="h-64 outline-none">
                {listReady ? (
                    <>
                        <Frimousse.Loading className="block">
                            <EmojiSkeleton label={loadingLabel} columns={columns} />
                        </Frimousse.Loading>
                        <Frimousse.Empty className="grid h-full place-items-center text-ui text-fg-tertiary">
                            {emptyLabel}
                        </Frimousse.Empty>
                        <Frimousse.List components={listComponents} />
                    </>
                ) : (
                    <EmojiSkeleton label={loadingLabel} columns={columns} />
                )}
            </Frimousse.Viewport>
        </Frimousse.Root>
    )
}

export type EmojiPickerProps = {
    value: string | null
    onChange: (emoji: string | null) => void
    label: string
    removeLabel: string
    searchLabel: string
    emptyLabel: string
    loadingLabel?: string
    revealOnHover?: boolean
}

export const EmojiPicker = memo(function EmojiPicker({
    value,
    onChange,
    label,
    removeLabel,
    searchLabel,
    emptyLabel,
    loadingLabel = "Loading emoji",
    revealOnHover,
}: EmojiPickerProps) {
    const [open, setOpen] = useState(false)
    const choose = (emoji: string | null) => {
        onChange(emoji)
        setOpen(false)
    }
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                render={
                    <button
                        type="button"
                        aria-label={label}
                        onPointerEnter={preloadEmojiData}
                        onFocus={preloadEmojiData}
                        className={cn(
                            "press-shrink grid size-12 max-md:w-auto max-md:min-w-touch max-md:[place-items:center_start] place-items-center rounded-lg text-glyph-lg text-fg-tertiary outline-none transition-colors duration-150 hover:bg-band hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus aria-expanded:bg-band",
                            revealOnHover &&
                                !value &&
                                "opacity-0 focus-visible:opacity-100 group-hover/reveal:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100",
                        )}
                    >
                        {value ?? <SmilePlus aria-hidden className="size-5" />}
                    </button>
                }
            />
            <PopoverContent
                align="start"
                aria-label={label}
                className="w-[280px] gap-1 rounded-lg p-2 shadow-medium max-md:px-2 max-md:[--sheet-title-inset:--spacing(2)]"
            >
                <EmojiGrid
                    onEmojiSelect={choose}
                    searchLabel={searchLabel}
                    emptyLabel={emptyLabel}
                    loadingLabel={loadingLabel}
                />
                {value && (
                    <Button
                        variant="ghost"
                        onClick={() => choose(null)}
                        className="mt-1 w-full justify-start max-md:px-2"
                    >
                        {removeLabel}
                    </Button>
                )}
            </PopoverContent>
        </Popover>
    )
})
