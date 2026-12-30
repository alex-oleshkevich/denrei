import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { GrillCard, type GrillCardProps } from "./GrillCard"
import { longQuestion, sampleRound } from "./round-sample"

function Stateful({ questions: initial, onEnd }: GrillCardProps) {
    const [questions, setQuestions] = useState(initial)
    return (
        <GrillCard
            questions={questions}
            onAnswer={async ({ plan_item_id }, answer) =>
                setQuestions((current) =>
                    current.map((other) => (other.plan_item_id === plan_item_id ? { ...other, answer } : other)),
                )
            }
            onEnd={async (how, shown) => {
                await onEnd(how, shown)
                setQuestions([])
            }}
        />
    )
}

const meta = preview.meta({
    title: "Blocks/Plans/Grill card",
    component: GrillCard,
    args: { questions: sampleRound, onAnswer: fn(async () => undefined), onEnd: fn(async () => undefined) },
    render: (args) => (
        <div className="max-w-[360px]">
            <Stateful {...args} />
        </div>
    ),
})

export const FirstQuestion = meta.story({})

export const LastQuestion = meta.story({
    args: {
        questions: sampleRound.map((question, index) =>
            index < sampleRound.length - 1 ? { ...question, answer: question.options[0]?.label ?? null } : question,
        ),
    },
})

export const OwnAnswer = meta.story({
    args: { questions: sampleRound.slice(0, 1).map((question) => ({ ...question, answer: "Until the shift ends" })) },
})

export const LongText = meta.story({ args: { questions: [longQuestion, ...sampleRound] } })

export const Phone = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const Dark = meta.story({ globals: { theme: "dark" } })
