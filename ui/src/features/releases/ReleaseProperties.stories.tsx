import { fn } from "storybook/test"
import { deliveryStatusData } from "@/features/apps/delivery-statuses-data"
import { daysFromToday, sampleDeliveryStatuses, sampleReleaseDetail } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ReleaseAppProperty, type ReleaseAppPropertyProps, ReleaseProperties } from "./ReleaseProperties"
import {
    canceledRelease,
    inProgressRelease,
    LONG_TEXT,
    plannedRelease,
    releasedRelease,
    sampleLink,
} from "./releases-sample"

const release = { ...inProgressRelease, deleted_at: null }
const webStatuses = deliveryStatusData(sampleDeliveryStatuses("web", "web"))
const storeStatuses = deliveryStatusData(sampleDeliveryStatuses("ios", "store"))
const CI_RUN_URL = "https://ci.example.com/run/81"

type AppSample = Partial<ReleaseAppPropertyProps> & Pick<ReleaseAppPropertyProps, "name" | "version">

const appRow = (statuses: ReleaseAppPropertyProps["statuses"], status: string | undefined, app: AppSample) => (
    <ReleaseAppProperty
        key={app.name}
        liveVersion={null}
        status={statuses.find((candidate) => candidate.name === status)}
        statuses={statuses}
        disabled={false}
        onChange={fn()}
        {...app}
    />
)

const apps = [
    appRow(webStatuses, "Deployed", { name: "Web", version: "3.2", liveVersion: "3.2", url: CI_RUN_URL }),
    appRow(storeStatuses, "In review", { name: "iOS", version: "3.2", liveVersion: "3.1.4" }),
    appRow(storeStatuses, "Pending", { name: "Android", version: "3.2", liveVersion: "3.1.2" }),
]

const meta = preview.meta({
    title: "Blocks/Releases/Release properties",
    component: ReleaseProperties,
    args: {
        release,
        epics: sampleReleaseDetail.epics.map((epic) => ({ ...epic, link: sampleLink(epic.epic_id) })),
        children: apps,
        wrapStatus: (trigger) => trigger,
        onTargetDateChange: fn(),
        onChangeApps: fn(),
    },
    decorators: [
        (Story) => (
            <div className="max-w-[320px]">
                <Story />
            </div>
        ),
    ],
})

export const CodeFreeze = meta.story({})
export const Planned = meta.story({ args: { release: { ...plannedRelease, deleted_at: null } } })
export const Released = meta.story({ args: { release: { ...releasedRelease, deleted_at: null } } })
export const Canceled = meta.story({ args: { release: { ...canceledRelease, deleted_at: null } } })
export const Trashed = meta.story({
    args: {
        release: { ...release, deleted_at: `${daysFromToday(-2)}T10:00:00Z` },
        wrapStatus: undefined,
        children: appRow(webStatuses, "Deployed", { name: "Web", version: "3.2", url: CI_RUN_URL, disabled: true }),
    },
})
export const FailedDelivery = meta.story({
    args: {
        children: [
            appRow(webStatuses, "Failed", { name: "Public API", version: "3.2", liveVersion: "3.1", url: CI_RUN_URL }),
            appRow(storeStatuses, "Rejected", { name: "iOS", version: "3.2" }),
        ],
    },
})
export const LoadingDelivery = meta.story({
    args: { children: appRow([], undefined, { name: "Web", version: "3.2", liveVersion: "3.1" }) },
})
export const DeliveryNotLoaded = meta.story({
    args: { children: appRow([], undefined, { name: "Web", version: "3.2", onRetry: fn() }) },
})
export const NoApps = meta.story({ args: { children: undefined, epics: undefined } })
export const LongContent = meta.story({
    args: {
        children: appRow(storeStatuses, "In review", {
            name: LONG_TEXT,
            version: "2026.12.20-rc.12+build.4471",
            liveVersion: "2026.11.30-rc.3",
            url: CI_RUN_URL,
        }),
    },
})
