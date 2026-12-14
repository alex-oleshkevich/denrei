import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EpicRow } from "./EpicRow"
import { sampleEpic, samplePeople } from "./epics-sample"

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

export const InProgress = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("In progress")).toBeVisible()
        await expect(canvas.getByRole("img", { name: /3 of 8 issues completed/ })).toBeVisible()
        await expect(canvas.getByText("38%")).toBeVisible()
        await expect(canvas.getByText("8")).toBeVisible()
    },
})

export const Planned = meta.story({
    args: {
        epic: sampleEpic({
            epic_id: "e2",
            title: "Payments v2",
            state: "planned",
            counted_issues: 0,
            completed_issues: 0,
        }),
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Planned")).toBeVisible()
        await expect(canvas.getByText("0%")).toBeVisible()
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
        }),
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Done")).toBeVisible()
        await expect(canvas.getByText("100%")).toBeVisible()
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
        }),
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("0%")).toBeVisible()
        await expect(canvas.getByText("0", { exact: true })).toBeVisible()
        await expect(canvas.queryByText(/NaN/)).toBeNull()
    },
})

export const NoLeadNoTargetDate = meta.story({
    args: {
        epic: sampleEpic({ epic_id: "e5", title: "Payments v2", lead_id: null, target_date: null }),
        lead: undefined,
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("—")).toBeVisible()
    },
})

export const LongTitle = meta.story({
    args: {
        epic: sampleEpic({
            epic_id: "e6",
            title: "Single sign-on for every workspace, with SCIM provisioning and audit logs for admins",
        }),
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByTitle(/^Single sign-on/)).toBeVisible()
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
