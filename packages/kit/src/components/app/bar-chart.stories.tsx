import preview from "../../../.storybook/preview"
import { BarChart } from "./bar-chart"

const meta = preview.meta({
    title: "Components/Bar chart",
    component: BarChart,
    tags: ["autodocs"],
    args: {
        title: "More was finished each day",
        bars: [
            { label: "Mon", value: 3 },
            { label: "Tue", value: 5 },
            { label: "Wed", value: 4 },
            { label: "Thu", value: 8 },
            { label: "Fri", value: 11 },
        ],
    },
    decorators: [(Story) => <div className="w-full max-w-xl">{Story()}</div>],
})

export const Default = meta.story({})

export const OneBar = meta.story({ args: { title: "Finished today", bars: [{ label: "Today", value: 6 }] } })

export const AllZero = meta.story({
    args: {
        title: "Nothing was finished this week",
        bars: ["Mon", "Tue", "Wed", "Thu", "Fri"].map((label) => ({ label, value: 0 })),
    },
})

export const LongLabels = meta.story({
    args: {
        title: "Work finished in each part of the product during the last month, from the busiest to the quietest",
        bars: [
            { label: "Checkout and payments", value: 14 },
            { label: "Search and filters", value: 9 },
            { label: "Order history", value: 5 },
            { label: "Account settings", value: 2 },
        ],
        formatValue: (value) => `${value} finished`,
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
