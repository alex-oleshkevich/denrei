import { type ReactNode, useEffect, useRef, useState } from "react"
import { cn } from "../../lib/utils"
import { Collapsible, CollapsibleTrigger } from "../ui/collapsible"

export type ShowMoreProps = {
    children: ReactNode
    className?: string
    lines?: number
}

const DEFAULT_LINES = 12
const TOGGLE_CLASS =
    "press-shrink mt-1 self-start rounded-md text-fg-tertiary text-meta hover:text-fg-secondary max-md:flex max-md:min-h-touch max-md:items-center"
const CLAMP_CLASSES: Record<number, string> = { 3: "line-clamp-3", 12: "line-clamp-12" }

export function ShowMore({ children, className, lines = DEFAULT_LINES }: ShowMoreProps) {
    const [isOpen, setIsOpen] = useState(false)
    const [isClamped, setIsClamped] = useState(false)
    const content = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const element = content.current
        if (!element || isOpen) return
        const measure = () => setIsClamped(element.scrollHeight > element.clientHeight)
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(element)
        return () => observer.disconnect()
    }, [isOpen])

    return (
        <Collapsible open={isOpen} onOpenChange={setIsOpen}>
            <div ref={content} className={cn(!isOpen && CLAMP_CLASSES[lines], className)}>
                {children}
            </div>
            {(isClamped || isOpen) && (
                <CollapsibleTrigger aria-controls={undefined} className={TOGGLE_CLASS}>
                    {isOpen ? "Show less" : "Show more"}
                </CollapsibleTrigger>
            )}
        </Collapsible>
    )
}

export type ShowMoreItemsProps<T> = {
    items: readonly T[]
    limit: number
    children: (shown: readonly T[]) => ReactNode
}

export function ShowMoreItems<T>({ items, limit, children }: ShowMoreItemsProps<T>) {
    const [isOpen, setIsOpen] = useState(false)

    return (
        <>
            {children(isOpen ? items : items.slice(0, limit))}
            {items.length > limit && (
                <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setIsOpen(!isOpen)}
                    className={TOGGLE_CLASS}
                >
                    {isOpen ? "Show less" : "Show more"}
                </button>
            )}
        </>
    )
}
