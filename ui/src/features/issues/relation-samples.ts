import { sampleIssues, sampleStatuses } from "@/test/sample-data"
import type { Relation, RelationKind } from "./relations-data"

const done = sampleStatuses[3]

export const relationTo = (index: number, kind: RelationKind): Relation => {
    const issue = sampleIssues[index]
    const status = sampleStatuses.find((candidate) => candidate.status_id === issue?.status_id)
    return {
        kind,
        issue: {
            issue_id: issue?.issue_id ?? "",
            project_id: issue?.project_id ?? "",
            key: `MOB-${issue?.number}`,
            title: issue?.title ?? "",
            status_id: issue?.status_id ?? "",
            category: status?.category ?? "backlog",
            deleted_at: null,
        },
    }
}

export const closedRelationTo = (index: number, kind: RelationKind): Relation => {
    const relation = relationTo(index, kind)
    return { ...relation, issue: { ...relation.issue, status_id: done?.status_id ?? "", category: "completed" } }
}

export const sampleRelations: Relation[] = [
    relationTo(1, "blocked_by"),
    closedRelationTo(2, "blocked_by"),
    relationTo(3, "blocks"),
    relationTo(4, "related"),
    relationTo(5, "duplicate_of"),
]
