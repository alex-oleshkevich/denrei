import { useEffect, useId, useState, useSyncExternalStore } from "react"
import { renderDiagram } from "./mermaid"

export type MermaidDiagramProps = {
    source: string
}

type Rendered = { svg: string } | { error: string }

function subscribeToTheme(onChange: () => void) {
    const observer = new MutationObserver(onChange)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    return () => observer.disconnect()
}

const isDarkTheme = () => document.documentElement.classList.contains("dark")

function errorLine(error: unknown) {
    const [first = ""] = String(error instanceof Error ? error.message : error).split("\n")
    return first.replace(/:$/, "")
}

export function MermaidDiagram({ source }: MermaidDiagramProps) {
    const id = useId()
    const isDark = useSyncExternalStore(subscribeToTheme, isDarkTheme)
    const [rendered, setRendered] = useState<Rendered>()

    useEffect(() => {
        let isCurrent = true
        renderDiagram(id, source, isDark).then(
            (svg) => isCurrent && setRendered({ svg }),
            (error: unknown) =>
                isCurrent &&
                setRendered({
                    error: errorLine(error),
                }),
        )
        return () => {
            isCurrent = false
        }
    }, [id, source, isDark])

    if (rendered && "error" in rendered) {
        return (
            <div data-slot="mermaid-error">
                <pre>
                    <code>{source}</code>
                </pre>
                <p role="alert" className="text-destructive text-sm">
                    {rendered.error}
                </p>
            </div>
        )
    }

    return rendered && "svg" in rendered ? (
        <div
            data-slot="mermaid-diagram"
            role="img"
            aria-label="Diagram"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: mermaid strict mode sanitizes the SVG with DOMPurify
            dangerouslySetInnerHTML={{ __html: rendered.svg }}
        />
    ) : (
        <div data-slot="mermaid-diagram" aria-busy="true" className="min-h-16" />
    )
}
