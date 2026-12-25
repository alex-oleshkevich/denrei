import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { UploadRow } from "./UploadRow"

const file = new File(["text"], "ride-along-with-a-courier.mov")

const meta = preview.meta({
    title: "Blocks/Plans/Upload row",
    component: UploadRow,
    args: { upload: { upload_id: "upload-1", file }, onRetry: fn(), onDismiss: fn() },
    decorators: [
        (Story) => (
            <ul className="mx-auto w-full max-w-xl">
                <Story />
            </ul>
        ),
    ],
})

export const Uploading = meta.story({})

export const Failed = meta.story({
    args: { upload: { upload_id: "upload-1", file, error: "The file must be 25 MB or smaller." } },
})
