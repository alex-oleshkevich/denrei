import { Button } from "@denrei/kit/components/ui/button"
import { ExternalLink, Trash2 } from "lucide-react"
import { memo, useCallback, useState } from "react"
import { parseEmbed } from "./embed"
import { ToolButton, ToolbarFrame } from "./MediaToolbar"

export type EmbedBlockProps = {
    url: string
    isFresh?: boolean
    onKeepLink?: () => void
    onRemove?: () => void
}

const NEAR_VIEWPORT = "300px"
const SANDBOX = "allow-scripts allow-same-origin allow-presentation allow-popups"
const PERMISSIONS = "fullscreen; picture-in-picture; encrypted-media"

function useNearViewport() {
    const [isNear, setNear] = useState(typeof IntersectionObserver === "undefined")

    const ref = useCallback((element: HTMLElement | null) => {
        if (!element || typeof IntersectionObserver === "undefined") return
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (!entry?.isIntersecting) return
                setNear(true)
                observer.disconnect()
            },
            { rootMargin: NEAR_VIEWPORT },
        )
        observer.observe(element)
    }, [])

    return [isNear, ref] as const
}

export const EmbedBlock = memo(function EmbedBlock({ url, isFresh, onKeepLink, onRemove }: EmbedBlockProps) {
    const embed = parseEmbed(url)
    const [isNear, frameRef] = useNearViewport()

    if (!embed) return null

    return (
        <div data-slot="media-frame" data-embed={embed.provider} className="relative w-full max-w-3xl">
            <div
                ref={frameRef}
                className="aspect-video w-full overflow-hidden rounded-card border border-line-secondary bg-card"
            >
                {isNear && (
                    <iframe
                        src={embed.src}
                        title={`${embed.provider} embed`}
                        sandbox={SANDBOX}
                        allow={PERMISSIONS}
                        allowFullScreen
                        referrerPolicy="strict-origin-when-cross-origin"
                        loading="lazy"
                        className="size-full border-0"
                    />
                )}
            </div>
            <ToolbarFrame>
                <ToolButton
                    label={`Open on ${embed.provider}`}
                    render={<a href={url} target="_blank" rel="noopener noreferrer" />}
                >
                    <ExternalLink />
                </ToolButton>
                {onRemove && (
                    <ToolButton label="Delete embed" onClick={onRemove}>
                        <Trash2 />
                    </ToolButton>
                )}
            </ToolbarFrame>
            <div contentEditable={false} className="mt-1 flex min-w-0 items-center gap-2 text-ui text-fg-tertiary">
                <span className="shrink-0">{embed.provider}</span>
                <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="min-w-0 flex-1 truncate underline underline-offset-2"
                >
                    {url}
                </a>
                {isFresh && onKeepLink && (
                    <Button variant="ghost" size="sm" onClick={onKeepLink}>
                        Keep as link
                    </Button>
                )}
            </div>
        </div>
    )
})
