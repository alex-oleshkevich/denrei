import type { Device } from "../design-types"
import type { MockupSummary } from "./mockup-cache"

export const NO_PROJECT = "none"
export const DEVICES: readonly Device[] = ["phone", "tablet", "desktop"]
const APPROVALS = ["approved", "changed", "open"] as const

export type MockupApproval = (typeof APPROVALS)[number]

export type MockupsSearch = { project?: string; device?: Device; approval?: MockupApproval }

const oneOf = <Value extends string>(value: unknown, allowed: readonly Value[]) =>
    allowed.find((candidate) => candidate === value)

export function parseMockupsSearch(search: Record<string, unknown>): MockupsSearch {
    return {
        project: typeof search.project === "string" && search.project !== "" ? search.project : undefined,
        device: oneOf(search.device, DEVICES),
        approval: oneOf(search.approval, APPROVALS),
    }
}

export const hasMockupFilters = ({ project, device, approval }: MockupsSearch) =>
    [project, device, approval].some((value) => value !== undefined)

export function approvalOf({
    approved_version,
    is_changed_since_approval,
}: Pick<MockupSummary, "approved_version" | "is_changed_since_approval">): MockupApproval {
    if (approved_version === null) return "open"
    return is_changed_since_approval ? "changed" : "approved"
}

export function filterMockups(mockups: readonly MockupSummary[], search: MockupsSearch, query: string) {
    return mockups.filter(
        (mockup) =>
            (search.project === undefined || (mockup.project?.project_id ?? NO_PROJECT) === search.project) &&
            (search.device === undefined || mockup.device === search.device) &&
            (search.approval === undefined || approvalOf(mockup) === search.approval) &&
            `${mockup.key} ${mockup.name}`.toLowerCase().includes(query),
    )
}
