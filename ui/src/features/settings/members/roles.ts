export type InviteRole = "admin" | "member" | "guest"
export type MemberRole = InviteRole | "owner"

export type MemberStatus = "active" | "invited" | "disabled"

export const ROLES: { value: InviteRole; label: string; description: string }[] = [
    { value: "admin", label: "Admin", description: "Manage members, billing and settings" },
    { value: "member", label: "Member", description: "Full access to projects" },
    { value: "guest", label: "Guest", description: "Only projects they’re invited to" },
]

export const ROLE_LABEL: Record<MemberRole, string> = {
    owner: "Owner",
    admin: "Admin",
    member: "Member",
    guest: "Guest",
}
