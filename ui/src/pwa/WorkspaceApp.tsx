import { useEffect } from "react"
import { forgetInstallPrompt } from "./install"

export type WorkspaceAppProps = { slug: string; name: string }

/** Makes the open workspace an app of its own that the browser can install. */
export function WorkspaceApp({ slug, name }: WorkspaceAppProps) {
    // biome-ignore lint/correctness/useExhaustiveDependencies: the prompt belongs to the workspace it was sent for.
    useEffect(() => forgetInstallPrompt, [slug])

    return (
        <>
            <link rel="manifest" href={`/${slug}/manifest.webmanifest?name=${encodeURIComponent(name)}`} />
            <meta name="apple-mobile-web-app-title" content={name} />
        </>
    )
}
