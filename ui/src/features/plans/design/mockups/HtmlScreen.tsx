import type { CSSProperties } from "react"

// A sandboxed frame still sends requests, so the policy comes first in the document and blocks every remote source.
const DOCUMENT_START = `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
`

export type HtmlScreenProps = {
    html: string
    /** Names the screen for people who cannot see it. */
    title: string
    /** What `prefers-color-scheme` answers inside the screen. */
    theme: "light" | "dark"
    style?: CSSProperties
}

/** An agent wrote the HTML, so it is hostile: no scripts, no requests, no links, and no access to the app. */
export function HtmlScreen({ html, title, theme, style }: HtmlScreenProps) {
    return (
        <div role="img" aria-label={title} style={style}>
            {/* A link could still replace the document of the frame, so nothing in it takes a click or focus. */}
            <iframe
                inert
                title={title}
                sandbox=""
                srcDoc={DOCUMENT_START + html}
                className="pointer-events-none size-full border-0"
                style={{ colorScheme: theme, backgroundColor: "Canvas" }}
            />
        </div>
    )
}
