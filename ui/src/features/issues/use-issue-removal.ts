import { toast } from "@denrei/kit/components/ui/toast"
import { useCallback } from "react"
import { reportIssueError } from "./issue-format"

type IssueRemovalInput = {
    deleteIssue: (issueId: string) => Promise<unknown>
    restoreIssue: (issueId: string) => Promise<unknown>
}

export function useIssueRemoval({ deleteIssue, restoreIssue }: IssueRemovalInput) {
    const restore = useCallback(
        (issueId: string) =>
            restoreIssue(issueId).catch((failure) => reportIssueError(failure, "Could not restore the issue")),
        [restoreIssue],
    )
    const remove = useCallback(
        (issueId: string, key: string) =>
            deleteIssue(issueId).then(
                () =>
                    toast.add({
                        title: `${key} deleted`,
                        actionProps: { children: "Undo", onClick: () => restore(issueId) },
                    }),
                (failure) => reportIssueError(failure, "Could not delete the issue"),
            ),
        [deleteIssue, restore],
    )
    return { remove, restore }
}
