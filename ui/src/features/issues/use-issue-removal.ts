import { toast } from "@denrei/kit/components/ui/toast"
import { useCallback } from "react"

type IssueRemovalInput = {
    deleteIssue: (issueId: string) => Promise<unknown>
    restoreIssue: (issueId: string) => Promise<unknown>
}

export function useIssueRemoval({ deleteIssue, restoreIssue }: IssueRemovalInput) {
    const restore = useCallback(
        (issueId: string) =>
            restoreIssue(issueId).catch((failure) =>
                toast.add({
                    title: failure instanceof Error ? failure.message : "Could not restore the issue",
                    type: "error",
                }),
            ),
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
                (failure) =>
                    toast.add({
                        title: failure instanceof Error ? failure.message : "Could not delete the issue",
                        type: "error",
                    }),
            ),
        [deleteIssue, restore],
    )
    return { remove, restore }
}
