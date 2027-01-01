import type { ComposerDraft } from "@denrei/kit/components/app/composer"
import type { QueryClient } from "@tanstack/react-query"

/** Names the session that is starting, before its chat shows. */
export type CarryTo = (sessionId: string) => void

type Carried = { read: () => string }

// In the query cache, so that a sign-out drops it with the rest and an unread one expires.
const carriedKey = (sessionId: string) => ["carried-text", sessionId]

/** What stays of `typed` after `sent` left it: what the person typed while the send ran. */
export function unsent(typed: string, sent: string) {
    const text = typed.trimStart()
    return text.startsWith(sent) ? text.slice(sent.length).trimStart() : typed
}

/** Keeps for the message box of a new session what was typed while it started. `read` runs when that box shows. */
export function carryText(queryClient: QueryClient, sessionId: string, read: () => string) {
    queryClient.setQueryData<Carried>(carriedKey(sessionId), { read })
}

/** The draft of a session's message box: carried text comes before the draft of the screen. */
export function sessionDraft(queryClient: QueryClient, sessionId: string, draft?: ComposerDraft): ComposerDraft {
    const queryKey = carriedKey(sessionId)

    return {
        text: queryClient.getQueryData<Carried>(queryKey)?.read() || draft?.text || "",
        onChange: (text) => {
            if (queryClient.getQueryData(queryKey)) queryClient.removeQueries({ queryKey, exact: true })
            draft?.onChange(text)
        },
    }
}
