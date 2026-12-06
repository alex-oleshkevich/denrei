import { Plus } from "lucide-react"
import { expect, fn } from "storybook/test"
import { Button } from "@/components/ui/button"
import preview from "../../../.storybook/preview"
import { GroupBand, List, ListRow } from "./list"

const meta = preview.meta({
    title: "Components/List",
    tags: ["autodocs"],
    component: ListRow,
    decorators: [
        (Story) => (
            <div className="@container/panel w-full">
                <Story />
            </div>
        ),
    ],
})

const Row = ({ text }: { text: string }) => (
    <ListRow>
        <span className="min-w-0 flex-1 truncate">{text}</span>
    </ListRow>
)

export const PlainRow = meta.story({ render: () => <Row text="Any content a row needs" /> })

export const Focused = meta.story({
    render: () => (
        <ListRow focused>
            <span className="min-w-0 flex-1 truncate">Keyboard cursor</span>
        </ListRow>
    ),
})

export const Selected = meta.story({
    render: () => (
        <ListRow selected>
            <span className="min-w-0 flex-1 truncate">Selected row</span>
        </ListRow>
    ),
})

export const Grouped = meta.story({
    render: () => (
        <List aria-label="Groups">
            <GroupBand
                label="In Progress"
                onToggle={fn()}
                actions={
                    <Button variant="ghost" size="icon-sm" aria-label="Add to In Progress">
                        <Plus />
                    </Button>
                }
            />
            <Row text="First row" />
            <Row text="Second row" />
            <GroupBand label="Backlog" collapsed onToggle={fn()} />
        </List>
    ),
    play: async ({ canvas, userEvent }) => {
        await userEvent.tab()
        await expect(canvas.getByRole("button", { name: "In Progress" })).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Backlog" })).toHaveAttribute("aria-expanded", "false")
    },
})
