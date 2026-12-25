import { Toaster } from "@denrei/kit/components/ui/toast"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { CommentBox } from "./CommentBox"

const meta = preview.meta({
    title: "Blocks/Issues/Comment box",
    component: CommentBox,
    args: {
        onSubmit: fn(() => Promise.resolve()),
        upload: fn((file: File) => Promise.resolve({ file_id: `id-${file.name}` })),
    },
    decorators: [
        (Story) => (
            <Toaster>
                <div className="@container/panel mx-auto w-full max-w-3xl">
                    <Story />
                </div>
            </Toaster>
        ),
    ],
})

export const Empty = meta.story({})

export const Reply = meta.story({ args: { onCancel: fn(), upload: undefined } })

export const SendsWithTheButton = meta.story({})

export const DoubleSendPostsOnce = meta.story({
    args: { onSubmit: fn(() => new Promise<void>((resolve) => setTimeout(resolve, 300))) },
})

export const FailureKeepsText = meta.story({
    args: { onSubmit: fn(() => Promise.reject(new Error("The server broke"))) },
})

// GIVEN a picked file and a comment
// WHEN Send is pressed
// THEN the comment posts with the file id and the chip clears
export const SendsPickedFile = meta.story({})

export const DropAddsChip = meta.story({})

export const RemoveChip = meta.story({})

export const UploadFailure = meta.story({
    args: { upload: fn(() => Promise.reject(new Error("Upload failed (500)"))) },
})

export const PaperclipByKeyboard = meta.story({})

export const WithoutUpload = meta.story({
    args: { upload: undefined },
})
