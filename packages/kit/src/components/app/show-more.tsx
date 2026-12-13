import { type ReactNode, useEffect, useRef, useState } from "react"
import { cn } from "../../lib/utils"
import { Collapsible, CollapsibleTrigger } from "../ui/collapsible"

export type ShowMoreProps = {
    children: ReactNode
    className?: string
}

export function ShowMore({ children, className }: ShowMoreProps) {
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
            <div ref={content} className={cn(!isOpen && "line-clamp-12", className)}>
                {children}
            </div>
            {(isClamped || isOpen) && (
                <CollapsibleTrigger
                    aria-controls={undefined}
                    className="mt-1 rounded-md text-fg-tertiary text-meta hover:text-fg-secondary"
                >
                    {isOpen ? "Show less" : "Show more"}
                </CollapsibleTrigger>
            )}
        </Collapsible>
    )
}
