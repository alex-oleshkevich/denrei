// Route-level fallbacks (pure): not found and render error, styled like Linear's empty panes (one large outlined
// glyph, one muted line, then actions). Inside the app shell they fill the content panel; outside it (`fullScreen`)
// they cover the window on bg-frame. Links arrive as `render` elements.
import { useRender } from "@base-ui/react/use-render"
import { ChevronRight, FileQuestionMark, Inbox, RotateCw, TriangleAlert } from "lucide-react"
import type { ReactElement, ReactNode } from "react"
import { Button, buttonVariants } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { cn } from "@/lib/utils"

type RouteStateFrameProps = {
    fullScreen?: boolean
    glyph: ReactNode
    line: string
    actions: ReactNode
    children?: ReactNode
}

function RouteStateFrame({ fullScreen, glyph, line, actions, children }: RouteStateFrameProps) {
    return (
        <div
            className={cn(
                "flex flex-1 flex-col items-center justify-center overflow-auto px-6 py-16 text-center",
                fullScreen && "min-h-svh bg-frame",
            )}
        >
            <span aria-hidden className="text-fg-tertiary [&_svg]:size-16">
                {glyph}
            </span>
            <p className="mt-4 text-fg-tertiary text-ui">{line}</p>
            <div className="mt-5 flex items-center gap-2">{actions}</div>
            {children}
        </div>
    )
}

type HomeLinkProps = { home: ReactElement; variant?: "default" | "ghost" }

/** `home` is the router link; it takes the button look, and stays a link for assistive tech. */
function HomeLink({ home, variant }: HomeLinkProps) {
    return useRender({
        render: home,
        props: {
            className: buttonVariants({ variant }),
            children: (
                <>
                    <Inbox /> Go to inbox
                </>
            ),
        },
    })
}

type NotFoundStateProps = {
    /** Outside the app shell: cover the window instead of the content panel. */
    fullScreen?: boolean
    /** Link element to the inbox, e.g. `<Link to="/$workspace/inbox" params={…} />`. */
    home: ReactElement
}

/** "Page not found" for unknown URLs. */
export function NotFoundState({ fullScreen, home }: NotFoundStateProps) {
    return (
        <RouteStateFrame
            fullScreen={fullScreen}
            glyph={<FileQuestionMark strokeWidth={1} />}
            line="Page not found"
            actions={<HomeLink home={home} />}
        />
    )
}

type ErrorStateProps = {
    fullScreen?: boolean
    /** Error message shown in the collapsible details block. */
    message: string
    onReload: () => void
    /** Link element to the inbox. */
    home: ReactElement
}

/** "Something went wrong" for errors thrown while loading or rendering a route. */
export function ErrorState({ fullScreen, message, onReload, home }: ErrorStateProps) {
    return (
        <RouteStateFrame
            fullScreen={fullScreen}
            glyph={<TriangleAlert strokeWidth={1} />}
            line="Something went wrong"
            actions={
                <>
                    <Button onClick={onReload}>
                        <RotateCw /> Reload
                    </Button>
                    <HomeLink home={home} variant="ghost" />
                </>
            }
        >
            {message && (
                <Collapsible className="mt-4 flex w-full max-w-[60ch] flex-col items-center">
                    <CollapsibleTrigger className="flex h-control items-center gap-1.5 rounded-md px-2 text-fg-tertiary text-meta outline-none transition-colors duration-150 hover:text-fg-secondary hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus data-panel-open:[&>svg]:rotate-90">
                        <ChevronRight className="size-3" />
                        Error details
                    </CollapsibleTrigger>
                    <CollapsibleContent className="mt-2 w-full">
                        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-band p-3 text-left font-mono text-fg-secondary text-meta">
                            {message}
                        </pre>
                    </CollapsibleContent>
                </Collapsible>
            )}
        </RouteStateFrame>
    )
}
