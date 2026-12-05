import { Ban, CircleCheck } from "lucide-react"
import preview from "../../../../.storybook/preview"
import { SettingsBox, SettingsGroup, SettingsRow, SettingsTableHeader } from "./layout"

type Member = { name: string; email: string; role: "Owner" | "Admin" | "Member"; is_disabled: boolean }

const members: Member[] = [
    { name: "Alex Morgan", email: "alex@denrei.dev", role: "Owner", is_disabled: false },
    { name: "Priya Raman", email: "priya@denrei.dev", role: "Admin", is_disabled: false },
    { name: "Sam Ortiz", email: "sam@denrei.dev", role: "Member", is_disabled: true },
]

const longMember: Member = {
    name: "Bartholomew Featherstonehaugh-Wolcott the Third",
    email: "bartholomew.featherstonehaugh-wolcott.the-third@a-very-long-company-domain.example.com",
    role: "Member",
    is_disabled: false,
}

type MembersTableProps = { rows: Member[]; state?: "ready" | "loading" | "error" }

/** Story-local stand-in for the members page: shows how the frame composes. */
function MembersTable({ rows, state = "ready" }: MembersTableProps) {
    return (
        <div className="@container/panel max-w-3xl p-6">
            <SettingsGroup title="Members" description="People and agents with access to this workspace.">
                <SettingsBox>
                    <SettingsTableHeader label="Name">
                        <span className="w-20">Role</span>
                        <span className="w-24">Status</span>
                    </SettingsTableHeader>
                    {state === "loading" && <SettingsRow title="Loading members..." />}
                    {state === "error" && <SettingsRow title="Could not load members" description="Try again." />}
                    {state === "ready" && rows.length === 0 && <SettingsRow title="No members yet" />}
                    {state === "ready" &&
                        rows.map((member) => (
                            <SettingsRow
                                key={member.email}
                                columns
                                title={member.is_disabled ? `${member.name} (deleted)` : member.name}
                                description={member.email}
                                control={
                                    <>
                                        <span className="w-20 text-fg-secondary text-ui">{member.role}</span>
                                        <span className="flex w-24 items-center gap-1.5 text-fg-secondary text-ui">
                                            {member.is_disabled ? (
                                                <Ban className="size-4 text-fg-tertiary" />
                                            ) : (
                                                <CircleCheck className="size-4 text-fg-tertiary" />
                                            )}
                                            {member.is_disabled ? "Disabled" : "Active"}
                                        </span>
                                    </>
                                }
                            />
                        ))}
                </SettingsBox>
            </SettingsGroup>
        </div>
    )
}

const meta = preview.meta({ component: MembersTable, title: "Components/App/Settings/Members table" })

export const Default = meta.story({ args: { rows: members } })

export const Empty = meta.story({ args: { rows: [] } })

export const Loading = meta.story({ args: { rows: [], state: "loading" } })

export const LoadFailed = meta.story({ args: { rows: [], state: "error" } })

export const LongContent = meta.story({ args: { rows: [longMember, ...members] } })
