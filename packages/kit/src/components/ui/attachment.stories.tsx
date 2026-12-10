import { FileTextIcon, XIcon } from "lucide-react"
import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import {
    Attachment,
    AttachmentAction,
    AttachmentActions,
    AttachmentContent,
    AttachmentDescription,
    AttachmentGroup,
    AttachmentMedia,
    AttachmentTitle,
} from "./attachment"
import { FileName } from "./file-name"

const meta = preview.meta({ component: Attachment, title: "Primitives/Attachment", tags: ["autodocs"] })

const ERROR_DESCRIPTION = "group-data-[state=error]/attachment:text-destructive"

const STATES = ["idle", "uploading", "processing", "error", "done"] as const

export const States = meta.story({
    render: () => (
        <AttachmentGroup className="flex-col items-start">
            {STATES.map((state) => (
                <Attachment key={state} state={state}>
                    <AttachmentMedia>
                        <FileTextIcon />
                    </AttachmentMedia>
                    <AttachmentContent>
                        <AttachmentTitle>screenshot.png</AttachmentTitle>
                        <AttachmentDescription className={ERROR_DESCRIPTION}>{state}</AttachmentDescription>
                    </AttachmentContent>
                    <AttachmentActions>
                        <AttachmentAction aria-label={`Remove ${state}`}>
                            <XIcon />
                        </AttachmentAction>
                    </AttachmentActions>
                </Attachment>
            ))}
        </AttachmentGroup>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Remove error" })).toBeVisible()
    },
})

export const Sizes = meta.story({
    render: () => (
        <AttachmentGroup className="flex-col items-start">
            {(["default", "sm", "xs"] as const).map((size) => (
                <Attachment key={size} size={size}>
                    <AttachmentContent>
                        <AttachmentTitle>{size}</AttachmentTitle>
                    </AttachmentContent>
                </Attachment>
            ))}
        </AttachmentGroup>
    ),
})

export const LongName = meta.story({
    render: () => (
        <div className="w-48">
            <Attachment>
                <AttachmentContent>
                    <AttachmentTitle>
                        <FileName name="a-very-long-screenshot-file-name-from-safari-on-ios.png" />
                    </AttachmentTitle>
                </AttachmentContent>
            </Attachment>
        </div>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByText(".png")).toBeVisible()
    },
})

export const Dark = meta.story({ ...States.input, globals: { theme: "dark" } })
