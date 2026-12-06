// Members table of workspace settings: search toolbar, group box with column captions, member row.

import { Person, type PersonData } from "@denrei/kit/components/app/people"
import { Pill } from "@denrei/kit/components/app/pills"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { SearchField } from "@denrei/kit/components/app/search-field"
import {
    SettingsBox,
    SettingsGroup,
    SettingsRow,
    SettingsTableHeader,
} from "@denrei/kit/components/app/settings/layout"
import { cn } from "@denrei/kit/lib/utils"
import { ShieldCheck } from "lucide-react"
import { type ComponentProps, memo, type ReactNode } from "react"
import { type ContextMenuAction, withContextMenu } from "@/hoc/withContextMenu"
import { type MemberRole, ROLE_LABEL } from "./roles"

/** Column widths shared by the header and the rows; the date columns are RowColumns. */
const COL = {
    role: "w-[96px] shrink-0 @max-md/card:w-auto",
    joined: "w-[64px] shrink-0",
    menu: "w-[28px] shrink-0",
}

export type MembersToolbarProps = {
    query: string
    onQueryChange: (query: string) => void
    /** Actions after the search field (add members). */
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
                        <RowColumn priority={4}>
                            <span className={COL.joined}>Joined</span>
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
    isDisabled?: boolean
    memberRole: MemberRole
    joined: ReactNode
    /** Actions of the "…" menu and the right-click menu: change role, disable. */
    getActions: () => readonly RowMenuAction[]
}

const MemberRowView = memo(function MemberRowView({
    person,
    name,
    description,
    inactive,
    isCurrentUser,
    isDisabled,
    memberRole,
    joined,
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
                    </span>
                }
                description={
                    <span className="block truncate" title={description}>
                        {description}
                    </span>
                }
                control={
                    <>
                        <span className={COL.role}>
                            <Pill
                                tone={memberRole === "owner" ? "brand" : "neutral"}
                                icon={memberRole === "owner" ? <ShieldCheck /> : undefined}
                            >
                                {ROLE_LABEL[memberRole]}
                            </Pill>
                        </span>
                        <RowColumn priority={4}>
                            <span className={cn(COL.joined, "tabular text-fg-tertiary text-meta")}>{joined}</span>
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
