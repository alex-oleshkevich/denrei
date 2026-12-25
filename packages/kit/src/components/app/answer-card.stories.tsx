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

export const LongCommand = meta.story({
    args: {
        title: `cd /work/mobile && ${"DATABASE_URL=postgres://localhost/test ".repeat(4)}pnpm exec vitest run ${"src/features/authentication/".repeat(6)}\njust verify`,
        choices: [
            { id: "allow_once", label: "Allow once" },
            {
                id: "allow_always",
                label: "Always allow every command that starts with pnpm exec vitest run in this project folder",
            },
            { id: "reject", label: "Reject" },
        ],
    },
})

export const LongCommandMobile = meta.story({
    ...LongCommand.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const Dark = meta.story({ ...Approval.input, globals: { theme: "dark" } })
