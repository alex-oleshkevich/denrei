import { fn } from "storybook/test"
import { sampleDeliveryStatuses } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { DeliveryStatusesSettings } from "./DeliveryStatusesSettings"
import { deliveryStatusData } from "./delivery-statuses-data"

const store = sampleDeliveryStatuses("ios", "store")

const meta = preview.meta({
    title: "Blocks/Apps/Delivery statuses",
    component: DeliveryStatusesSettings,
    args: {
        statuses: deliveryStatusData(store),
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

export const AppStore = meta.story({})

export const WebOrServer = meta.story({
    args: { statuses: deliveryStatusData(sampleDeliveryStatuses("web", "web")) },
})

export const LongNames = meta.story({
    args: {
        statuses: deliveryStatusData(store.map((status) => ({ ...status, name: `${status.name} by the store team` }))),
    },
})
