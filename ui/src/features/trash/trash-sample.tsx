import { CircleDashed } from "lucide-react"
import { fn } from "storybook/test"
import { daysFromToday } from "@/test/sample-data"
import type { TrashItem } from "./TrashList"

export const LONG_TITLE =
    "Payment retries keep running after the customer cancels the subscription and the invoice is already void"

const TITLES = [
    "Refund posts twice",
    "Export hangs on large ledgers",
    "Rename the billing page",
    "Dark theme for emails",
]

export const trashedIssue = (number: number, change: Partial<TrashItem> = {}): TrashItem => ({
    id: `trashed-${number}`,
    title: TITLES[number % TITLES.length] ?? "",
    code: `PAY-${number}`,
    icon: <CircleDashed className="size-4 shrink-0 text-fg-tertiary" />,
    deleted_at: `${daysFromToday(-number)}T10:00:00Z`,
    context: {
        issue: {
            key: `PAY-${number}`,
            title: TITLES[number % TITLES.length] ?? "",
            isDeleted: true,
            restore: fn(),
            addSubIssue: fn(),
            openPicker: fn(),
        },
    },
    ...change,
})

export const sampleTrash = [1, 2, 3, 4].map((number) => trashedIssue(number))
