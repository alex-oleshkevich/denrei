import { Button } from "@denrei/kit/components/ui/button"
import { fn } from "storybook/test"
import { deliveryStatusData } from "@/features/apps/delivery-statuses-data"
import { sampleDeliveryStatuses } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { DeliveryStatusPicker } from "./DeliveryStatusPicker"

const storeStatuses = deliveryStatusData(sampleDeliveryStatuses("ios", "store"))
const webStatuses = deliveryStatusData(sampleDeliveryStatuses("web", "web"))
const idOf = (statuses: typeof webStatuses, name: string) =>
    statuses.find((status) => status.name === name)?.delivery_status_id ?? ""

const meta = preview.meta({
    title: "Blocks/Releases/Delivery status picker",
    component: DeliveryStatusPicker,
    args: {
        open: true,
        value: idOf(storeStatuses, "In review"),
        statuses: storeStatuses,
        onChange: fn(),
        children: <Button variant="outline">In review</Button>,
    },
})

export const AppStore = meta.story({})
export const Web = meta.story({
    args: {
        value: idOf(webStatuses, "Deployed"),
        statuses: webStatuses,
        children: <Button variant="outline">Deployed</Button>,
    },
})
