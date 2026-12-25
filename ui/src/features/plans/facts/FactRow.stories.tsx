import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { FactRow } from "./FactRow"
import type { PlanFact } from "./facts-data"
import { longFacts, sampleFacts } from "./facts-sample"

const factOf = (id: string, facts = sampleFacts) => facts.find(({ plan_item_id }) => plan_item_id === id) as PlanFact

const meta = preview.meta({
    title: "Blocks/Plans/Fact row",
    component: FactRow,
    args: {
        fact: factOf("fact-user"),
        isSelected: false,
        isAnswering: false,
        onChange: fn(),
        onAnswer: fn(),
        onAnswerCancel: fn(),
        onShowMessage: fn(),
        getCommands: () => ({
            isPinned: false,
            edit: fn(),
            answer: fn(),
            changeKind: fn(),
            setPinned: fn(),
            ask: fn(),
            remove: fn(),
        }),
    },
    decorators: [
        (Story) => (
            <div className="@container/main">
                <Story />
            </div>
        ),
    ],
})

export const FromTheChat = meta.story({})

export const FromAWebPage = meta.story({ args: { fact: factOf("fact-android") } })

export const FromAnUnsafeAddress = meta.story({ args: { fact: factOf("fact-unsafe", longFacts) } })

export const Pinned = meta.story({ args: { fact: factOf("fact-duplicate") } })

export const Selected = meta.story({ args: { isSelected: true } })

export const OpenQuestion = meta.story({ args: { fact: factOf("fact-keep") } })

export const Answering = meta.story({ args: { fact: factOf("fact-keep"), isAnswering: true } })

export const LongText = meta.story({ args: { fact: factOf("fact-long", longFacts) } })
