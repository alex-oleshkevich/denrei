import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { AttachmentChip, AttachmentGallery } from "./attachments"

const SAMPLE_IMAGE = "/sample-image.svg"

const meta = preview.meta({
    title: "Components/Attachments",
    component: AttachmentGallery,
    decorators: [
        (Story) => (
            <div className="@container/panel mx-auto w-full max-w-xl">
                <Story />
            </div>
        ),
    ],
})

export const Gallery = meta.story({
    args: {
        attachments: [
            { id: "1", name: "before.png", size: 120_000, isImage: true, url: SAMPLE_IMAGE },
            { id: "2", name: "after.png", size: 98_000, isImage: true, url: `${SAMPLE_IMAGE}?after` },
            { id: "3", name: "trace.log", size: 5_400, isImage: false, url: "#" },
            { id: "4", name: `${"very-long-file-name-".repeat(6)}.pdf`, size: 3_400_000, isImage: false, url: "#" },
        ],
    },
})

export const Chips = meta.story({
    args: { attachments: [] },
    render: () => {
        const onRemove = fn()
        return (
            <div className="flex flex-wrap gap-1.5">
                <AttachmentChip name="screenshot.png" onRemove={onRemove} />
                <AttachmentChip name="recording.mp4" isUploading onRemove={onRemove} />
                <AttachmentChip name={`${"long-name-".repeat(12)}.pdf`} onRemove={onRemove} />
            </div>
        )
    },
})
