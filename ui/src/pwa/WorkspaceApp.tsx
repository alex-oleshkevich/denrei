import { useTheme } from "@denrei/kit/theme"
import { useEffect } from "react"
import { forgetInstallPrompt } from "./install"

export type WorkspaceAppProps = { slug: string; name: string }

/** Makes the open workspace an app of its own that the browser can install. */
export function WorkspaceApp({ slug, name }: WorkspaceAppProps) {
    // biome-ignore lint/correctness/useExhaustiveDependencies: the prompt belongs to the workspace it was sent for.
    useEffect(() => forgetInstallPrompt, [slug])

    const { resolvedTheme } = useTheme()
    // biome-ignore lint/correctness/useExhaustiveDependencies: the variable has another value in each theme.
    useEffect(() => {
        const color = getComputedStyle(document.documentElement).getPropertyValue("--boot-panel")
        document.querySelector("meta[name=theme-color]")?.setAttribute("content", color)
    }, [resolvedTheme])

    // React would add a second link, and iOS would choose between them.
    useEffect(() => {
        document
            .querySelector("link[rel=apple-touch-icon]")
            ?.setAttribute("href", `/${slug}/app-icon.png?name=${encodeURIComponent(name)}`)
    }, [slug, name])

    return (
        <>
            <link rel="manifest" href={`/${slug}/manifest.webmanifest?name=${encodeURIComponent(name)}`} />
            <meta name="apple-mobile-web-app-title" content={name} />
        </>
    )
}
