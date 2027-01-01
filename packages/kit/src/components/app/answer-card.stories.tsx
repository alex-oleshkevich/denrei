import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { AnswerCard } from "./answer-card"

const meta = preview.meta({
    title: "Components/AnswerCard",
    tags: ["autodocs"],
    component: AnswerCard,
    args: {
        label: "Question",
        title: "Which database should the tests use?",
        choices: [
            { id: "local", label: "Local", hint: "Fast, and every run starts empty.", isRecommended: true },
            { id: "shared", label: "Shared", hint: "Slower, with real data." },
            { id: "none", label: "No database" },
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

export const Options = meta.story({})

export const MultipleChoices = meta.story({ args: { onChooseMany: fn() } })

export const FocusRing = meta.story({})

export const LabelsOnly = meta.story({
    args: {
        choices: [
            { id: "yes", label: "Yes" },
            { id: "no", label: "No" },
        ],
    },
})

export const NoOptions = meta.story({
    args: { choices: [], note: "Write your answer below." },
})

export const WithNote = meta.story({
    args: { note: "Or write your own answer below." },
})

export const Disabled = meta.story({
    args: { disabled: true, note: "You cannot answer now." },
})

export const AnswerByKey = meta.story({})

const longText = (length: number) => "A long answer that must wrap on a phone. ".repeat(5).slice(0, length)

export const LongContent = meta.story({
    args: {
        title: `Which of these should happen for ${"src/features/authentication/".repeat(6)}\nbefore the release?`,
        choices: [
            { id: "first", label: longText(100), hint: longText(200), isRecommended: true },
            { id: "second", label: "x".repeat(100), hint: "y".repeat(200) },
        ],
    },
})

export const LongContentMobile = meta.story({
    ...LongContent.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const Dark = meta.story({ ...Options.input, globals: { theme: "dark" } })
