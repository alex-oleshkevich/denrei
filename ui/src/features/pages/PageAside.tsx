import { Person } from "@denrei/kit/components/app/people"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { HueDot } from "@denrei/kit/components/app/pills"
import { PropGroup, PropRow } from "@denrei/kit/components/app/properties"
import { Link } from "@tanstack/react-router"
import { CalendarDays, Pencil } from "lucide-react"
import { memo } from "react"
import type { LinkedFrom } from "@/features/issues"
import { ago, formatDate } from "@/lib/dates"
import { pageLink } from "@/lib/page-path"
import type { PageDetailData } from "./pages-data"

const staticRow = "hover:bg-transparent hover:text-fg-secondary"

export type PageAsideProps = { page: PageDetailData; author?: PersonOption; workspace: string; linkedFrom?: LinkedFrom }

export const PageAside = memo(function PageAside({ page, author, workspace, linkedFrom }: PageAsideProps) {
    return (
        <>
            <PropGroup title={<span className="@max-5xl/panel:sr-only">Properties</span>}>
                <PropRow render={<div />} icon={<CalendarDays />} className={staticRow}>
                    <span className="text-fg-tertiary">Created</span> {formatDate(page.created_at)}
                </PropRow>
                <PropRow render={<div />} icon={<Pencil />} className={staticRow}>
                    <span className="text-fg-tertiary">Edited</span> {ago(page.updated_at)}
                </PropRow>
                <PropRow render={<div />} icon={<Person person={author} size={16} />} className={staticRow}>
                    {author?.name ?? "Someone"}
                </PropRow>
            </PropGroup>
            {page.epics.length > 0 && (
                <PropGroup title="Epics">
                    {page.epics.map((epic) => (
                        <PropRow
                            key={epic.epic_id}
                            icon={<HueDot hue={epic.hue} />}
                            render={
                                <Link
                                    to="/$workspace/projects/$key/epics/$epic_id"
                                    params={{ workspace, key: epic.home, epic_id: epic.epic_id }}
                                />
                            }
                        >
                            {epic.title}
                        </PropRow>
                    ))}
                </PropGroup>
            )}
            {linkedFrom &&
                (linkedFrom.pages.length > 0 || linkedFrom.issues.length > 0 || linkedFrom.epics.length > 0) && (
                    <PropGroup title="Linked from">
                        {linkedFrom.pages.map((linked) => (
                            <PropRow
                                key={linked.page_id}
                                icon={linked.icon}
                                render={<Link {...pageLink(workspace, linked)} />}
                            >
                                {linked.title}
                            </PropRow>
                        ))}
                        {linkedFrom.issues.map((issue) => (
                            <PropRow
                                key={issue.issue_id}
                                icon={null}
                                render={<Link to="/$workspace/issue/$key" params={{ workspace, key: issue.key }} />}
                            >
                                {issue.key} {issue.title}
                            </PropRow>
                        ))}
                        {linkedFrom.epics.map((epic) => (
                            <PropRow
                                key={epic.epic_id}
                                icon={null}
                                render={
                                    <Link
                                        to="/$workspace/projects/$key/epics/$epic_id"
                                        params={{ workspace, key: epic.home, epic_id: epic.epic_id }}
                                    />
                                }
                            >
                                {epic.title}
                            </PropRow>
                        ))}
                    </PropGroup>
                )}
        </>
    )
})
