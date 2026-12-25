import type { PersonData } from "@denrei/kit/components/app/people"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import type { PageDetailData, PageSummaryData } from "./pages-data"

const ANA_ID = "01900000-0000-7000-8000-0000000000a1"
const MANY_PAGES = 1000

export const LONG_PAGE_TITLE =
    "Quarterly release checklist for the mobile app, including the store review steps, the staged rollout plan and the rollback runbook"

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

export const samplePage = (index: number, change: Partial<PageSummaryData> = {}): PageSummaryData => ({
    page_id: `01900000-0000-7000-8000-${String(index).padStart(12, "0")}`,
    project_id: null,
    home: "wiki",
    parent_id: null,
    sort_order: 1,
    title: `Page ${index}`,
    icon: null,
    version: 1,
    author_id: ANA_ID,
    created_at: minutesAgo(index * 60 + 600),
    updated_at: minutesAgo(index * 60),
    deleted_at: null,
    ...change,
})

export const samplePages: PageSummaryData[] = [
    samplePage(1, { title: "Release checklist", icon: "📦" }),
    samplePage(2, { title: "Runbook", icon: "📘" }),
    samplePage(3, { title: "Old notes" }),
    samplePage(4, { title: "", icon: "📝" }),
]

export const sampleTrashedPages: PageSummaryData[] = [
    samplePage(11, { title: "Old notes", deleted_at: "2026-12-05T09:00:00Z" }),
    samplePage(12, { title: "Draft pricing", icon: "💶", deleted_at: "2026-12-03T09:00:00Z" }),
]

export const manyPages: PageSummaryData[] = Array.from({ length: MANY_PAGES }, (_, index) =>
    samplePage(index + 1, { title: `Page number ${index + 1}` }),
)

export const sampleAuthor: PersonOption = { id: ANA_ID, name: "Ana Kim", hue: "indigo" }

export const samplePresence: (PersonData & { id: string })[] = [
    { id: ANA_ID, name: "Ana Kim", hue: "indigo" },
    { id: "01900000-0000-7000-8000-0000000000a2", name: "Omar Haddad", hue: "red" },
    { id: "01900000-0000-7000-8000-0000000000a3", name: "Ben Ito", hue: "orange" },
    { id: "01900000-0000-7000-8000-0000000000a4", name: "Lea Novak", hue: "teal" },
]

export const sampleHomes = [
    { project_id: null, label: "Wiki" },
    { project_id: "p1", label: "Mobile app" },
    { project_id: "p2", label: "Payments" },
]

export const samplePageDetail = (change: Partial<PageDetailData> = {}): PageDetailData => ({
    ...samplePage(1, { title: "Release checklist", icon: "📦", version: 3 }),
    body: "## Before the freeze\n\nAsk the team to merge.",
    discardable: false,
    full_width: false,
    epics: [],
    ancestors: [],
    children: [],
    ...change,
})

export const sampleTreePages: PageSummaryData[] = [
    samplePage(21, { title: "Mobile handbook", icon: "🚂", sort_order: 1 }),
    samplePage(22, { title: "On-call", icon: "🚨", parent_id: samplePage(21).page_id, sort_order: 1 }),
    samplePage(23, { title: "SSO rollout", icon: "🗝️", parent_id: samplePage(21).page_id, sort_order: 2 }),
    samplePage(24, { title: "Release checklist", icon: "📦", sort_order: 2 }),
    samplePage(25, { title: "SSO runbook", parent_id: samplePage(23).page_id, sort_order: 1 }),
]
