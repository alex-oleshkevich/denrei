import { useEffect } from "react"

const APP_NAME = "Denrei"
const SEPARATOR = " · "

export type DocumentTitleProps = { parts: (string | undefined)[] }

export function documentTitle(parts: (string | undefined)[]) {
    return [...parts.filter(Boolean), APP_NAME].join(SEPARATOR)
}

export function useDocumentTitle(parts: (string | undefined)[]) {
    const title = documentTitle(parts)
    useEffect(() => {
        document.title = title
    }, [title])
}

export function DocumentTitle({ parts }: DocumentTitleProps) {
    useDocumentTitle(parts)
    return null
}
