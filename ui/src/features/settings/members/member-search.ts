import type { MemberStatus } from "./roles"

export const MEMBER_STATUSES: readonly MemberStatus[] = ["active", "invited", "disabled"]

export type MemberSearch = { status?: MemberStatus }

export const parseMemberSearch = (search: Record<string, unknown>): MemberSearch => ({
    status: MEMBER_STATUSES.find((status) => status === search.status),
})
