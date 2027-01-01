import { type Reference, ReferenceChip, type ReferenceSource } from "@denrei/editor"
import { Person } from "@denrei/kit/components/app/people"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { Link } from "@tanstack/react-router"
import { useMemo } from "react"
import { PageReferenceChip } from "@/features/pages"
import type { ProjectData } from "@/features/projects"
import { issueKey } from "./issue-format"
import { StatusIcon } from "./issue-icons"
import { useWorkspacePeople } from "./issue-people"
import { AVATAR_SIZE, type IssueData, type StatusData } from "./issues-data"
import { useLinkSearchSource } from "./links-data"

const MAX_SUGGESTIONS = 20
const ISSUE_KEY = /(?<=^|[\s(])[A-Z][A-Z0-9]{1,4}-\d+$/

const matches = (text: string, query: string) => text.toLowerCase().includes(query.toLowerCase())

const statusIcon = (issue: IssueData, statuses: readonly StatusData[]) => (
    <StatusIcon status={statuses.find((status) => status.status_id === issue.status_id)} />
)

const mentionSource = (assignable: readonly PersonOption[]): ReferenceSource => ({
    trigger: "@",
    label: "Mention someone",
    empty: "No matching people",
    search: (query) =>
        assignable
            .filter((person) => matches(person.name, query))
            .slice(0, MAX_SUGGESTIONS)
            .map((person) => ({
                kind: "user",
                id: person.id,
                label: person.name,
                icon: <Person person={person} size={AVATAR_SIZE} />,
            })),
})

const issueSource = (
    project: ProjectData,
    issue_id: string | undefined,
    issues: readonly IssueData[],
    statuses: readonly StatusData[],
): ReferenceSource => ({
    trigger: "#",
    label: "Reference an issue",
    empty: "No matching issues",
    search: (query) =>
        issues
            .filter(
                (issue) => issue.issue_id !== issue_id && matches(`${issueKey(project, issue)} ${issue.title}`, query),
            )
            .slice(0, MAX_SUGGESTIONS)
            .map((issue) => ({
                kind: "issue",
                id: issue.issue_id,
                label: issue.title,
                hint: issueKey(project, issue),
                icon: statusIcon(issue, statuses),
            })),
    autolink: {
        pattern: ISSUE_KEY,
        accept: (key) => {
            const issue = issues.find((candidate) => issueKey(project, candidate) === key)
            return issue && { kind: "issue", id: issue.issue_id }
        },
    },
})

export function useReferenceSources(
    workspace: string,
    project: ProjectData | undefined,
    issue_id: string | undefined,
    issues: readonly IssueData[],
    statuses: readonly StatusData[],
    assignable: readonly PersonOption[],
) {
    const linkSource = useLinkSearchSource(workspace)
    const { agents } = useWorkspacePeople(workspace)
    return useMemo<readonly ReferenceSource[]>(
        () => [
            mentionSource([...assignable, ...agents]),
            ...(project ? [issueSource(project, issue_id, issues, statuses)] : []),
            linkSource,
        ],
        [project, issue_id, issues, statuses, assignable, agents, linkSource],
    )
}

export function useReferenceChips(
    workspace: string,
    project: ProjectData | undefined,
    issues: readonly IssueData[],
    statuses: readonly StatusData[],
    people: readonly PersonOption[],
) {
    return useMemo(() => {
        const issueById = new Map(issues.map((issue) => [issue.issue_id, issue]))
        const personById = new Map(people.map((person) => [person.id, person]))

        function chip({ kind, id }: Reference, isLinked: boolean) {
            if (kind === "page" || kind === "epic")
                return <PageReferenceChip workspace={workspace} page_id={id} linked={isLinked} kind={kind} />

            const person = kind === "user" ? personById.get(id) : undefined
            if (person)
                return <ReferenceChip label={person.name} person icon={<Person person={person} size={AVATAR_SIZE} />} />

            // shortcut: only the open project's issues resolve; others show as missing until a workspace-wide lookup exists.
            const issue = kind === "issue" ? issueById.get(id) : undefined
            if (!issue || !project)
                return <ReferenceChip label={kind === "user" ? "Unknown person" : "Unknown issue"} missing />

            const issueChip = <ReferenceChip label={issue.title} icon={statusIcon(issue, statuses)} />
            if (!isLinked) return issueChip
            return (
                <Link
                    to="/$workspace/issue/$key"
                    params={{ workspace, key: issueKey(project, issue) }}
                    className="press-shrink rounded-md outline-none focus-visible:ring-2 focus-visible:ring-focus max-md:inline-flex max-md:min-h-touch max-md:min-w-touch max-md:max-w-full max-md:items-center max-md:justify-center max-md:align-middle max-md:[&>span]:min-w-0 md:[@media(hover:none)]:inline-block md:data-press:inline-block"
                >
                    {issueChip}
                </Link>
            )
        }

        return {
            renderReference: (reference: Reference) => chip(reference, false),
            renderLinkedReference: (reference: Reference) => chip(reference, true),
        }
    }, [workspace, project, issues, statuses, people])
}
