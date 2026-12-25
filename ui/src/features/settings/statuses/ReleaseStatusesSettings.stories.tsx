import { fn } from "storybook/test"
import { releaseStatusData } from "@/features/releases"
import { sampleReleaseStatuses } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { ReleaseStatusesSettings } from "./ReleaseStatusesSettings"

const LONG_NAMES = ["Waiting for the scope meeting", "Regression pass on all devices!!", "Staged"]

const meta = preview.meta({
    title: "Blocks/Settings/Release statuses",
    component: ReleaseStatusesSettings,
    args: {
        statuses: releaseStatusData(sampleReleaseStatuses),
        onCreate: fn(async () => undefined),
        onRename: fn(async () => undefined),
        onMove: fn(async () => undefined),
        onDelete: fn(async () => undefined),
    },
    decorators: [
        (Story) => (
            <div className="max-w-2xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const LongNames = meta.story({
    args: {
        statuses: releaseStatusData(
            sampleReleaseStatuses.map((status, index) => ({ ...status, name: LONG_NAMES[index] ?? status.name })),
        ),
    },
})

export const OneStatusInEachCategory = meta.story({
    args: {
        statuses: releaseStatusData(sampleReleaseStatuses.filter(({ status_id }) => status_id !== "staging")),
    },
})
