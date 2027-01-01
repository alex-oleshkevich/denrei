import preview from "../../../.storybook/preview"
import { EpicRow } from "./EpicRow"
import { noCounts, sampleEpic, samplePeople } from "./epics-sample"

const meta = preview.meta({
    title: "Blocks/Epics/Epic row",
    component: EpicRow,
    args: {
        epic: sampleEpic({ epic_id: "e1", title: "Offline sync", hue: "teal" }),
        lead: samplePeople[0],
        getActions: () => [],
        // biome-ignore lint/a11y/useAnchorContent: the row renders the title inside the link
        link: <a href="/acme/projects/MOB/epics/e1" />,
    },
    decorators: [
        (Story) => (
            <div className="@container/panel w-full">
                <Story />
            </div>
        ),
    ],
})

export const InProgress = meta.story({})

export const Planned = meta.story({
    args: {
        epic: sampleEpic({
            epic_id: "e2",
            title: "Payments v2",
            state: "planned",
            counted_issues: 0,
            completed_issues: 0,
            category_counts: noCounts,
        }),
    },
})

export const Done = meta.story({
    args: {
        epic: sampleEpic({
            epic_id: "e3",
            title: "Onboarding refresh",
            state: "done",
            counted_issues: 6,
            completed_issues: 6,
            category_counts: { ...noCounts, completed: 6 },
        }),
    },
})

export const AllCanceled = meta.story({
    args: {
        epic: sampleEpic({
            epic_id: "e4",
            title: "Retire legacy exports",
            state: "done",
            counted_issues: 0,
            completed_issues: 0,
            category_counts: { ...noCounts, canceled: 2 },
        }),
    },
})

export const NoLeadNoTargetDate = meta.story({
    args: {
        epic: sampleEpic({ epic_id: "e5", title: "Payments v2", lead_id: null, target_date: null }),
        lead: undefined,
    },
})

export const LongTitle = meta.story({
    args: {
        epic: sampleEpic({
            epic_id: "e6",
            title: "Single sign-on for every workspace, with SCIM provisioning and audit logs for admins",
        }),
    },
})

export const Narrow = meta.story({
    decorators: [
        (Story) => (
            <div className="w-[375px]">
                <Story />
            </div>
        ),
    ],
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
