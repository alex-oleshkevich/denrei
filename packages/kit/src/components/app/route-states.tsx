import { useRender } from "@base-ui/react/use-render"
import { ChevronRight, FileQuestionMark, LayoutGrid, RotateCw, TriangleAlert } from "lucide-react"
import type { ReactElement, ReactNode } from "react"
import { cn } from "../../lib/utils"
import { Button, buttonVariants } from "../ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../ui/collapsible"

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

type HomeActionProps = { homeLabel?: string; homeIcon?: ReactNode }

type HomeLinkProps = HomeActionProps & { home: ReactElement; variant?: "default" | "ghost" }

function HomeLink({ home, homeLabel = "Go to Overview", homeIcon = <LayoutGrid />, variant }: HomeLinkProps) {
    return useRender({
        render: home,
        props: {
            className: buttonVariants({ variant }),
            children: (
                <>
                    {homeIcon} {homeLabel}
                </>
            ),
        },
    })
}

type NotFoundStateProps = HomeActionProps & {
    fullScreen?: boolean
    line?: string
    home: ReactElement
}

export function NotFoundState({ fullScreen, line = "Page not found", home, homeLabel, homeIcon }: NotFoundStateProps) {
    return (
        <RouteStateFrame
            fullScreen={fullScreen}
            glyph={<FileQuestionMark strokeWidth={1} />}
            line={line}
            actions={<HomeLink home={home} homeLabel={homeLabel} homeIcon={homeIcon} />}
        />
    )
}

type ErrorStateProps = HomeActionProps & {
    fullScreen?: boolean
    line?: string
    message?: string
    onReload: () => void
    home: ReactElement
}

export function ErrorState({
    fullScreen,
    line = "Something went wrong",
    message,
    onReload,
    home,
    homeLabel,
    homeIcon,
}: ErrorStateProps) {
    return (
        <RouteStateFrame
            fullScreen={fullScreen}
            glyph={<TriangleAlert strokeWidth={1} />}
            line={line}
            actions={
                <>
                    <Button onClick={onReload}>
                        <RotateCw /> Reload
                    </Button>
                    <HomeLink home={home} homeLabel={homeLabel} homeIcon={homeIcon} variant="ghost" />
                </>
            }
        >
            {message && (
                <Collapsible className="mt-4 flex w-full max-w-[60ch] flex-col items-center">
                    <CollapsibleTrigger className="press-shrink flex h-control items-center gap-1.5 rounded-md px-2 text-fg-tertiary text-meta outline-none transition-colors duration-150 hover:text-fg-secondary hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus data-panel-open:[&>svg]:rotate-90">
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
