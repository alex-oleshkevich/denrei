import { useCallback, useLayoutEffect, useRef, useState } from "react"
import type { LateFixDialogProps } from "@/features/releases/LateFixDialog"
import { releaseLabel } from "@/features/releases/release-parts"
import type { ReleaseView } from "@/features/releases/releases-data"
import { ApiError } from "@/lib/api"
import { issueErrorMessage, issueKey } from "./issue-format"
import { CLOSED_CATEGORIES, type IssueData, type LateFix, type StatusData } from "./issues-data"

export type ReleaseChangeContext = {
    releases: readonly ReleaseView[]
    reloadRelease: (release_id: string) => Promise<ReleaseView | undefined>
    projectKey: string
    issues: readonly IssueData[]
    /** Project issues that `issues` leaves out, such as sub-issues outside the shown release. */
    otherIssues?: readonly IssueData[]
    statuses: readonly StatusData[]
}

type Change = { release_id?: string | null; title?: string }

type Pending = Pick<LateFixDialogProps, "issue" | "releaseLabel" | "statusName" | "hasOpenSubIssues"> & {
    send: (late_fix: LateFix) => Promise<unknown>
    done: (isSaved: boolean) => void
}

const isReleaseRefusal = (failure: unknown) =>
    failure instanceof ApiError && failure.status === 422 && "release_id" in failure.fields

export function useReleaseChange(context: ReleaseChangeContext) {
    const latest = useRef(context)
    useLayoutEffect(() => {
        latest.current = context
    })
    const [pending, setPending] = useState<Pending>()
    const [isSaving, setSaving] = useState(false)
    const [error, setError] = useState<string>()

    const save = useCallback(
        async <Sent extends Change>(
            change: Sent,
            send: (change: Sent & { late_fix?: LateFix }) => Promise<unknown>,
            issue_id?: string,
        ) => {
            const { release_id } = change
            let release = latest.current.releases.find((candidate) => candidate.release_id === release_id)
            if (release?.stage !== "stabilizing") {
                try {
                    await send(change)
                    return true
                } catch (failure) {
                    // The release can be locked after the picker opened.
                    if (!release_id || !isReleaseRefusal(failure)) throw failure
                    release = await latest.current.reloadRelease(release_id)
                    if (release?.stage !== "stabilizing") throw failure
                }
            }
            const { statuses, projectKey } = latest.current
            const issues = [...latest.current.issues, ...(latest.current.otherIssues ?? [])]
            const issue = issues.find((candidate) => candidate.issue_id === issue_id)
            const closed = new Set(
                statuses.filter((status) => CLOSED_CATEGORIES.includes(status.category)).map((s) => s.status_id),
            )
            const locked = release
            return new Promise<boolean>((done) => {
                setError(undefined)
                setPending({
                    issue: issue
                        ? { issue_key: issueKey({ key: projectKey }, issue), title: issue.title }
                        : { title: change.title ?? "" },
                    releaseLabel: releaseLabel(locked),
                    statusName: locked.status.name,
                    hasOpenSubIssues: issues.some((sub) => sub.parent_id === issue_id && !closed.has(sub.status_id)),
                    send: (late_fix) => send({ ...change, late_fix }),
                    done,
                })
            })
        },
        [],
    )

    const finish = (isSaved: boolean) => {
        pending?.done(isSaved)
        setPending(undefined)
    }
    const lateFix: LateFixDialogProps | undefined = pending && {
        ...pending,
        isSaving,
        error,
        onClose: () => !isSaving && finish(false),
        onAdd: async (reason) => {
            setSaving(true)
            setError(undefined)
            try {
                await pending.send({ reason })
                finish(true)
            } catch (failure) {
                setError(issueErrorMessage(failure))
            } finally {
                setSaving(false)
            }
        },
    }

    return { save, lateFix }
}
