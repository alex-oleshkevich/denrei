import { type ComponentProps, useState } from "react"
import { fn } from "storybook/test"
import { KeyboardHost } from "@/test/keyboard-host"
import preview from "../../../../.storybook/preview"
import { FactList } from "./FactList"
import { changeFact, withoutFact } from "./facts-data"
import { longFacts, sampleFacts } from "./facts-sample"

function Stateful({ facts: initial, ...props }: ComponentProps<typeof FactList>) {
    const [facts, setFacts] = useState(initial)
    return (
        <FactList
            {...props}
            facts={facts}
            onChange={(id, change) => setFacts((current) => changeFact(current, id, change))}
            onRemove={(id) => setFacts((current) => withoutFact(current, id))}
        />
    )
}

const meta = preview.meta({
    title: "Blocks/Plans/Fact list",
    component: FactList,
    args: {
        facts: sampleFacts,
        isFiltered: false,
        onClearFilters: fn(),
        onFocusAdd: fn(),
        onChange: fn(),
        onRemove: fn(),
        onSelect: fn(),
        onAsk: fn(),
        onShowMessage: fn(),
    },
    render: (args) => (
        <div className="@container/main">
            <KeyboardHost />
            <Stateful {...args} />
        </div>
    ),
})

export const Default = meta.story({})

export const OneKind = meta.story({ args: { facts: sampleFacts.filter(({ kind }) => kind === "question") } })

export const Empty = meta.story({ args: { facts: [] } })

export const NoResult = meta.story({ args: { facts: [], isFiltered: true } })

export const LongText = meta.story({ args: { facts: longFacts } })
