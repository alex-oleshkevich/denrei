import { ApiError } from "@/lib/api"
import { createSaveQueue } from "@/lib/live/save-queue"
import type { Mockup, MockupComment, MockupVersion } from "../design-types"

const NOT_FOUND = 404
export const MOCKUPS_MODEL = "mockups"
export const VERSIONS_MODEL = "mockup_versions"

/** A list of a whole workspace leaves the screens out; a row asks for its own. */
export type MockupSummary = Omit<Mockup, "content" | "comments">

/** `components` are the ones of the project that the screen can use, `variants` the other screens of its group. */
export type MockupView = Mockup & { components: Mockup[]; variants: Mockup[] }

/** `is_current` says that the screen still looks like the version. */
export type MockupVersionSummary = Omit<MockupVersion, "content"> & { is_current: boolean }
export type MockupVersionView = MockupVersion & { components: Mockup[] }

export type NewMockup = Pick<Mockup, "name" | "device" | "content"> & {
    kind?: Mockup["kind"]
    plan_id: string | null
    project_id: string | null
    source_path?: string
}

export type NewMockupComment = Pick<MockupComment, "comment_id" | "part_id" | "x" | "y" | "body">

/** The version that was saved before the screen was replaced, which is what Undo goes back to. */
export type ReplacedMockup = Mockup & { saved_version: number }

export type CachedMockups = (Mockup | MockupSummary)[] | MockupView

// One request at a time per mockup, so the server gets the edits in the order the person made them.
export const mockupRequests = createSaveQueue<unknown>()

/** For each mockup with changes on their way: how many, and what the server has without them. */
export const unsavedMockups = new Map<string, { changes: number; saved: Mockup | undefined }>()

export const mockupsPath = (slug: string) => `/api/workspaces/${encodeURIComponent(slug)}/mockups`
export const mockupPath = (slug: string, ref: string) => `${mockupsPath(slug)}/${encodeURIComponent(ref)}`

export const planScope = (planId: string) => `plan:${planId}`
export const isMissing = (error: unknown) => error instanceof ApiError && error.status === NOT_FOUND
export const rowsOf = (cached: CachedMockups | undefined) =>
    Array.isArray(cached) ? cached : cached ? [cached, ...cached.variants] : []
export const isWhole = (row: Mockup | MockupSummary): row is Mockup => "content" in row

function withChange<Row extends Mockup | MockupSummary>(row: Row, mockup_id: string, change: Partial<Mockup>): Row {
    if (row.mockup_id !== mockup_id) return row
    if (isWhole(row)) return { ...row, ...change }
    const { content: _, comments: __, ...summary } = change
    return { ...row, ...summary }
}

export function changedIn(cached: CachedMockups | undefined, mockup_id: string, change: Partial<Mockup>) {
    if (!cached) return cached
    if (Array.isArray(cached)) return cached.map((row) => withChange(row, mockup_id, change))
    const variants = cached.variants.map((row) => withChange(row, mockup_id, change))
    return { ...withChange(cached, mockup_id, change), variants }
}

export function withoutMockup(cached: CachedMockups | undefined, mockup_id: string) {
    if (!cached) return cached
    const isKept = (row: { mockup_id: string }) => row.mockup_id !== mockup_id
    return Array.isArray(cached) ? cached.filter(isKept) : { ...cached, variants: cached.variants.filter(isKept) }
}
