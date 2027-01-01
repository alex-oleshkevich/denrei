import { List } from "lucide-react"
import { memo, type RefObject, useCallback, useEffect, useRef, useState } from "react"
import { cn } from "../../lib/utils"
import { Button } from "../ui/button"
import { BottomSheet } from "./bottom-sheet"

export type TocHeading = { id: string; level: 1 | 2 | 3; text: string }

export type OutlineMinimapProps = {
    headings: readonly TocHeading[]
    active?: string
    onJump: (id: string) => void
    align?: "start" | "end"
    className?: string
}

const MIN_HEADINGS = 2
const ACTIVE_LINE = 0.25

const indent = { 1: "pl-2", 2: "pl-2", 3: "pl-5" }
const dash = { 1: "w-4", 2: "w-3", 3: "w-3" }

export const OutlineMinimap = memo(function OutlineMinimap({
    headings,
    active,
    onJump,
    align = "start",
    className,
}: OutlineMinimapProps) {
    if (headings.length === 0) return null
    return (
        <nav aria-label="On this page" className={cn("group/toc flex max-h-full flex-col", className)}>
            <ol
                aria-hidden
                className={cn(
                    "flex min-h-0 flex-col gap-2.5 overflow-hidden py-2 pl-1",
                    align === "end" ? "items-end" : "items-start",
                )}
            >
                {headings.map((heading) => (
                    <li
                        key={heading.id}
                        className={cn(
                            "h-0.5 shrink-0 rounded-full",
                            dash[heading.level],
                            heading.id === active ? "bg-fg-secondary" : "bg-fg-quaternary",
                        )}
                    />
                ))}
            </ol>
            <div
                className={cn(
                    "pointer-events-none absolute top-0 z-10 flex max-h-[60vh] w-58 flex-col overflow-y-auto rounded-lg bg-popover p-1 opacity-0 shadow-medium ring-1 ring-line-primary transition-opacity duration-150 group-focus-within/toc:pointer-events-auto group-focus-within/toc:opacity-100 group-hover/toc:pointer-events-auto group-hover/toc:opacity-100 group-hover/toc:duration-0",
                    align === "end" ? "right-0" : "left-0",
                )}
            >
                <p className="flex h-item items-center px-2.5 font-medium text-fg-tertiary text-meta">On this page</p>
                {headings.map((heading) => (
                    <button
                        key={heading.id}
                        type="button"
                        aria-current={heading.id === active ? "location" : undefined}
                        onClick={(event) => {
                            onJump(heading.id)
                            if (event.detail > 0) event.currentTarget.blur()
                        }}
                        className={cn(
                            "press-row flex h-item min-w-0 shrink-0 items-center rounded-md pr-2.5 text-left text-ui max-md:text-row transition-colors duration-150 hover:bg-band hover:duration-0",
                            indent[heading.level],
                            heading.id === active
                                ? "font-medium text-fg-primary"
                                : "text-fg-tertiary hover:text-fg-secondary",
                        )}
                    >
                        <span className="truncate">{heading.text || "Untitled heading"}</span>
                    </button>
                ))}
            </div>
        </nav>
    )
})

function readHeadings(root: HTMLElement): TocHeading[] {
    return Array.from(root.querySelectorAll<HTMLElement>("h1[id], h2[id], h3[id]"), (element) => ({
        id: element.id,
        level: Number(element.tagName[1]) as TocHeading["level"],
        text: element.textContent ?? "",
    }))
}

function isSame(a: readonly TocHeading[], b: readonly TocHeading[]) {
    return (
        a.length === b.length &&
        a.every((heading, index) => {
            const other = b[index]
            return heading.id === other?.id && heading.level === other.level && heading.text === other.text
        })
    )
}

function scrollParent(element: HTMLElement) {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent
    }
    return document.documentElement
}

function useDocumentOutline(container: RefObject<HTMLElement | null>, tracksActive: boolean) {
    const [headings, setHeadings] = useState<readonly TocHeading[]>([])
    const [active, setActive] = useState<string>()

    useEffect(() => {
        const root = container.current
        if (!root) return
        let frame = 0
        const read = () => {
            frame = 0
            const next = readHeadings(root)
            setHeadings((current) => (isSame(current, next) ? current : next))
        }
        const observer = new MutationObserver(() => {
            if (!frame) frame = requestAnimationFrame(read)
        })
        observer.observe(root, { subtree: true, childList: true, characterData: true, attributeFilter: ["id"] })
        read()
        return () => {
            observer.disconnect()
            cancelAnimationFrame(frame)
        }
    }, [container])

    useEffect(() => {
        const root = container.current
        if (!tracksActive || !root || headings.length < MIN_HEADINGS) return
        const elements = Array.from(root.querySelectorAll<HTMLElement>("h1[id], h2[id], h3[id]"))
        const scroller = scrollParent(root)
        const target = scroller === document.documentElement ? window : scroller
        let frame = 0
        const update = () => {
            frame = 0
            const isAtBottom =
                scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1
            const line = window.innerHeight * ACTIVE_LINE
            const current = isAtBottom
                ? elements.at(-1)
                : (elements.filter((element) => element.getBoundingClientRect().top <= line).at(-1) ?? elements[0])
            setActive(current?.id)
        }
        const onScroll = () => {
            if (!frame) frame = requestAnimationFrame(update)
        }
        target.addEventListener("scroll", onScroll, { passive: true })
        update()
        return () => {
            target.removeEventListener("scroll", onScroll)
            cancelAnimationFrame(frame)
        }
    }, [container, headings, tracksActive])

    const jump = useCallback(
        (id: string) => container.current?.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView({ block: "start" }),
        [container],
    )

    return { headings, active, jump }
}

export type DocumentOutlineProps = {
    container: RefObject<HTMLElement | null>
    className?: string
}

export const DocumentOutline = memo(function DocumentOutline({ container, className }: DocumentOutlineProps) {
    const { headings, active, jump } = useDocumentOutline(container, true)
    if (headings.length < MIN_HEADINGS) return null
    return <OutlineMinimap headings={headings} active={active} onJump={jump} align="end" className={className} />
})

export const DocumentOutlineSheet = memo(function DocumentOutlineSheet({ container, className }: DocumentOutlineProps) {
    const { headings, jump } = useDocumentOutline(container, false)
    const [open, setOpen] = useState(false)
    const chosenId = useRef<string>(undefined)
    if (headings.length < MIN_HEADINGS) return null
    const jumpWhenClosed = (isOpen: boolean) => {
        if (isOpen || !chosenId.current) return
        jump(chosenId.current)
        chosenId.current = undefined
    }
    return (
        <>
            <Button variant="ghost" className={className} onClick={() => setOpen(true)}>
                <List />
                On this page
            </Button>
            <BottomSheet open={open} onOpenChange={setOpen} onOpenChangeComplete={jumpWhenClosed} title="On this page">
                <nav aria-label="On this page" className="flex flex-col">
                    {headings.map((heading) => (
                        <button
                            key={heading.id}
                            type="button"
                            onClick={() => {
                                chosenId.current = heading.id
                                setOpen(false)
                            }}
                            className={cn(
                                "press-row flex min-h-touch min-w-0 items-center rounded-md pr-2 text-left text-fg-secondary text-ui max-md:text-row hover:bg-band",
                                heading.level === 3 ? "pl-8" : "pl-2",
                            )}
                        >
                            <span className="line-clamp-2">{heading.text || "Untitled heading"}</span>
                        </button>
                    ))}
                </nav>
            </BottomSheet>
        </>
    )
})
