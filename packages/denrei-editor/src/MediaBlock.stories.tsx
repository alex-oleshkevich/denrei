import { fn } from "storybook/test"
import preview from "../.storybook/preview"
import { MediaBlock } from "./MediaBlock"
import { AUDIO_ID, FILE_ID, IMAGE_ID, LONG_NAME_ID, MISSING_ID, resolveSampleFile, VIDEO_ID } from "./test/sample-files"

const meta = preview.meta({
    title: "Components/Media block",
    tags: ["autodocs"],
    component: MediaBlock,
    args: { fileId: IMAGE_ID, name: "mountains.svg", resolveFile: resolveSampleFile },
    decorators: [
        (Story) => (
            <div className="max-w-xl">
                <Story />
            </div>
        ),
    ],
})

export const Image = meta.story({})

export const Video = meta.story({
    args: { fileId: VIDEO_ID, name: "demo.mp4" },
})

export const Audio = meta.story({
    args: { fileId: AUDIO_ID, name: "standup.wav" },
})

export const File = meta.story({
    args: { fileId: FILE_ID, name: "retry-report.pdf" },
})

export const LongFileName = meta.story({
    name: "Long file name",
    args: { fileId: LONG_NAME_ID, name: "long.pdf" },
})

export const Pending = meta.story({
    args: { state: "pending", name: "photo.png" },
})

export const Failed = meta.story({
    args: { state: "error", name: "photo.png", onRemove: fn() },
})

export const Unavailable = meta.story({
    args: { fileId: MISSING_ID, name: "gone.png" },
})

export const ControlsFocused = meta.story({
    name: "Controls focused",
    args: { onRemove: fn() },
})

export const ViewImage = meta.story({
    name: "View image",
})

export const DownloadFile = meta.story({
    name: "Download file",
    args: { fileId: FILE_ID, name: "retry-report.pdf" },
})

export const AudioControls = meta.story({
    name: "Audio controls",
    args: { fileId: AUDIO_ID, name: "standup.wav", onRemove: fn() },
})

export const ClickImageOpensLightbox = meta.story({
    name: "Click image opens lightbox",
})
