import { sampleDeliveryStatuses } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { DeliveryStatusIcon } from "./DeliveryStatusIcon"
import { deliveryStatusData } from "./delivery-statuses-data"

const statuses = deliveryStatusData(sampleDeliveryStatuses("ios", "store"))

const meta = preview.meta({
    title: "Blocks/Apps/Delivery status icon",
    component: DeliveryStatusIcon,
    render: () => (
        <ul className="flex flex-col gap-2">
            {statuses.map((status) => (
                <li key={status.delivery_status_id} className="flex items-center gap-2 text-ui">
                    <DeliveryStatusIcon status={status} />
                    {status.name}
                </li>
            ))}
        </ul>
    ),
})

export const Categories = meta.story({ args: { status: statuses[0] as (typeof statuses)[number] } })
