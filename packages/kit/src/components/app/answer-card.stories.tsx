import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { AnswerCard } from "./answer-card"

const meta = preview.meta({
    title: "Components/AnswerCard",
    tags: ["autodocs"],
    component: AnswerCard,
    args: {
        label: "Waiting for approval",
        title: "Run `rm -rf build && npm run build` in the project folder?",
        choices: [
            { id: "allow_once", label: "Allow once" },
            { id: "allow_always", label: "Always allow" },
            { id: "reject", label: "Reject" },
        ],
        onChoose: fn(),
    },
    decorators: [
        (Story) => (
            <div className="@container/panel w-full max-w-xl">
                <Story />
            </div>
        ),
    ],
})

export const Approval = meta.story({})

export const FocusRing = meta.story({})

export const WithNote = meta.story({
    args: { note: "The runner is offline. Stop the session or wait for it to come back." },
})

export const Disabled = meta.story({
    args: {
        disabled: true,
        note: "The runner is offline. Stop the session or wait for it to come back.",
    },
})

export const AnswerByKey = meta.story({})

export const Dark = meta.story({ ...Approval.input, globals: { theme: "dark" } })
