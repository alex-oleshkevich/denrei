// Members table of workspace settings: search toolbar, group box with column captions, member row.
import { Ban, CircleCheck, ShieldCheck } from "lucide-react"
import { type ComponentProps, memo, type ReactNode } from "react"
import { Person, type PersonData } from "@/components/app/people"
import { Pill } from "@/components/app/pills"
import { RowColumn } from "@/components/app/responsive"
import { RowMenu, type RowMenuAction } from "@/components/app/row-menu"
import { SearchField } from "@/components/app/search-field"
import { SettingsBox, SettingsGroup, SettingsRow, SettingsTableHeader } from "@/components/app/settings/layout"
import { type ContextMenuAction, withContextMenu } from "@/hoc/withContextMenu"
import { cn } from "@/lib/utils"
import { type MemberRole, type MemberStatus, ROLE_LABEL } from "./roles"

/** Column widths shared by the header and the rows; the date columns are RowColumns. */
const COL = {
    role: "w-[96px] shrink-0 @max-md/card:w-auto",
    status: "w-[88px] shrink-0 @max-md/card:w-auto",
    joined: "w-[64px] shrink-0",
    seen: "w-[72px] shrink-0",
    menu: "w-[28px] shrink-0",
}

export type MembersToolbarProps = {
    query: string
    onQueryChange: (query: string) => void
    /** Actions after the search field (invite, add existing user). */
    children: ReactNode
}

/** Search field left, workspace actions after it. */
export function MembersToolbar({ query, onQueryChange, children }: MembersToolbarProps) {
    return (
        <div className="mb-6 flex flex-wrap items-center gap-2">
            <SearchField
                value={query}
                onValueChange={onQueryChange}
                label="Search members"
                placeholder="Search by name or email"
                className="w-[28ch] @max-md/panel:w-full"
            />
            {children}
        </div>
    )
}

/** True when `q` (lowercased, trimmed) is empty or found in the name or email. */
export function matchesMember(q: string, name: string, email: string): boolean {
    return !q || name.toLowerCase().includes(q) || email.toLowerCase().includes(q)
}

export type MembersGroupProps = {
    title?: ReactNode
    description?: ReactNode
    /** Show the column captions; true once per page, above the first box. */
    header: boolean
    children: ReactNode
}

/** One settings box of members; `header` puts the column captions on top. */
export function MembersGroup({ title, description, header, children }: MembersGroupProps) {
    return (
        <SettingsGroup title={title} description={description}>
            <SettingsBox>
                {header && (
                    <SettingsTableHeader label="Name">
                        <span className={COL.role}>Role</span>
                        <span className={COL.status}>Status</span>
                        <RowColumn priority={4}>
                            <span className={COL.joined}>Joined</span>
                        </RowColumn>
                        <RowColumn priority={3}>
                            <span className={COL.seen}>Last seen</span>
                        </RowColumn>
                        <span className={COL.menu} />
                    </SettingsTableHeader>
                )}
                {children}
            </SettingsBox>
        </SettingsGroup>
    )
}

export type MemberRowProps = Omit<ComponentProps<"div">, "title"> & {
    /** The member; a pending invite has none and shows a blank avatar. */
    person?: PersonData
    name: string
    description: string
    /** Suspended member or pending invite: muted name, grey avatar. */
    inactive?: boolean
    isCurrentUser?: boolean
    /** Disabled members are never deleted; they stay listed with "(deleted)" after the name. */
    isDisabled?: boolean
    memberRole: MemberRole
    status: MemberStatus
    joined: ReactNode
    lastSeen: ReactNode
    /** Actions of the "…" menu and the right-click menu: change role, disable. */
    getActions: () => readonly RowMenuAction[]
}

type StatusLabelProps = { status: MemberStatus }

const statusLabel: Record<MemberStatus, string> = { active: "Active", invited: "Invited", disabled: "Disabled" }

/** Status as icon and text; invited gets the brand dot, disabled is muted. */
function StatusLabel({ status }: StatusLabelProps) {
    return (
        <span
            className={cn(
                "flex items-center gap-1.5 whitespace-nowrap text-meta [&_svg]:size-3.5",
                status === "disabled" ? "text-fg-tertiary" : "text-fg-secondary",
            )}
        >
            {status === "active" && <CircleCheck aria-hidden />}
            {status === "invited" && <span aria-hidden className="size-2 shrink-0 rounded-full bg-brand" />}
            {status === "disabled" && <Ban aria-hidden />}
            {statusLabel[status]}
        </span>
    )
}

const MemberRowView = memo(function MemberRowView({
    person,
    name,
    description,
    inactive,
    isCurrentUser,
    isDisabled,
    memberRole,
    status,
    joined,
    lastSeen,
    getActions,
    ...props
}: MemberRowProps) {
    const isMuted = inactive || isDisabled

    return (
        <div {...props}>
            <SettingsRow
                columns
                icon={
                    <span className={cn("inline-flex", isMuted && "grayscale")}>
                        {person ? (
                            <Person person={person} size={20} />
                        ) : (
                            <span
                                aria-hidden
                                className="size-5 shrink-0 rounded-full border border-fg-quaternary border-dashed"
                            />
                        )}
                    </span>
                }
                title={
                    <span className="flex min-w-0">
                        <span className={cn("truncate", isMuted && "text-fg-secondary")} title={name}>
                            {name}
                        </span>
                        {isCurrentUser && (
                            <span className="shrink-0 whitespace-pre font-normal text-fg-tertiary"> (you)</span>
                        )}
                        {isDisabled && (
                            <span className="shrink-0 whitespace-pre font-normal text-fg-tertiary"> (deleted)</span>
                        )}
                    </span>
                }
                description={
                    <span className="block truncate" title={description}>
                        {description}
                    </span>
                }
                control={
                    <>
                        <span className="flex items-center gap-3 @max-md/card:flex-col @max-md/card:items-end @max-md/card:gap-1">
                            <span className={COL.role}>
                                <Pill
                                    tone={memberRole === "owner" ? "brand" : "neutral"}
                                    icon={memberRole === "owner" ? <ShieldCheck /> : undefined}
                                >
                                    {ROLE_LABEL[memberRole]}
                                </Pill>
                            </span>
                            <span className={COL.status}>
                                <StatusLabel status={status} />
                            </span>
                        </span>
                        <RowColumn priority={4}>
                            <span className={cn(COL.joined, "tabular text-fg-tertiary text-meta")}>{joined}</span>
                        </RowColumn>
                        <RowColumn priority={3}>
                            <span
                                className={cn(COL.seen, "tabular flex items-center gap-1.5 text-fg-tertiary text-meta")}
                            >
                                {lastSeen}
                            </span>
                        </RowColumn>
                        <span className={COL.menu}>
                            <RowMenu label={`Actions for ${name}`} getActions={getActions} />
                        </span>
                    </>
                }
            />
        </div>
    )
})

/** Member row: avatar, name and email, role and status, dates, "…" menu and right-click menu. */
export const MemberRow = withContextMenu(MemberRowView, (props) => props.getActions() as readonly ContextMenuAction[])
