import preview from "../../../../../.storybook/preview"
import { ApprovalMark, DeviceIcon } from "./mockup-parts"
import { bannerMockup, changedMockup } from "./mockups-sample"

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/Marks",
    component: ApprovalMark,
    args: { mockup: bannerMockup },
})

export const Approved = meta.story({})

export const ChangedSinceApproval = meta.story({ args: { mockup: changedMockup } })

export const Devices = meta.story({
    render: () => (
        <div className="flex gap-3">
            <DeviceIcon device="phone" />
            <DeviceIcon device="tablet" />
            <DeviceIcon device="desktop" />
        </div>
    ),
})
