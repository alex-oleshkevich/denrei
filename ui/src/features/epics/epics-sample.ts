import type { PersonOption } from "@denrei/kit/components/app/pickers"
import type { CategoryCounts, EpicData } from "@/features/issues"

export const samplePeople: PersonOption[] = [
    { id: "u1", name: "Jonas Berg", hue: "indigo" },
    { id: "u2", name: "Ana Kim", hue: "indigo" },
]

export const noCounts: CategoryCounts = {
    backlog: 0,
    unstarted: 0,
    started: 0,
    completed: 0,
    canceled: 0,
    duplicate: 0,
}

export const sampleEpic = (overrides: Partial<EpicData> & Pick<EpicData, "epic_id" | "title">): EpicData => ({
    project_id: "p1",
    description: "",
    lead_id: "u1",
    start_date: null,
    target_date: "2026-12-05",
    hue: "indigo",
    state: "in_progress",
    counted_issues: 8,
    completed_issues: 3,
    category_counts: { backlog: 1, unstarted: 2, started: 2, completed: 3, canceled: 1, duplicate: 0 },
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
})

export const sampleEpics: EpicData[] = [
    sampleEpic({ epic_id: "e1", title: "Offline sync", hue: "teal" }),
    sampleEpic({
        epic_id: "e2",
        title: "Single sign-on for every workspace, with SCIM provisioning and audit logs for admins",
        hue: "purple",
        state: "planned",
        lead_id: "u2",
        target_date: "2027-01-20",
        counted_issues: 0,
        completed_issues: 0,
        category_counts: noCounts,
    }),
    sampleEpic({
        epic_id: "e3",
        title: "Onboarding refresh",
        hue: "green",
        state: "done",
        target_date: "2026-12-10",
        counted_issues: 6,
        completed_issues: 6,
        category_counts: { ...noCounts, completed: 6 },
    }),
    sampleEpic({
        epic_id: "e4",
        title: "Retire legacy exports",
        hue: "orange",
        state: "done",
        target_date: "2026-12-12",
        counted_issues: 0,
        completed_issues: 0,
        category_counts: { ...noCounts, canceled: 2 },
    }),
    sampleEpic({
        epic_id: "e5",
        title: "Payments v2",
        hue: "blue",
        state: "planned",
        lead_id: null,
        target_date: null,
        counted_issues: 4,
        completed_issues: 0,
        category_counts: { ...noCounts, backlog: 3, unstarted: 1 },
    }),
]
