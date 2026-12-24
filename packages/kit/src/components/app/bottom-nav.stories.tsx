import { Activity, CircleCheck, FileText, Inbox, Menu, Plus } from "lucide-react"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { BottomNav, type BottomNavItem } from "./bottom-nav"

const items: BottomNavItem[] = [
    // biome-ignore-start lint/a11y/useAnchorContent: the tab renders its icon and label inside the link
    { id: "inbox", label: "Inbox", icon: <Inbox />, render: <a href="#inbox" />, isCurrent: true },
    { id: "tasks", label: "Tasks", icon: <CircleCheck />, render: <a href="#tasks" /> },
    { id: "docs", label: "Docs", icon: <FileText />, render: <a href="#docs" /> },
    { id: "activity", label: "Activity", icon: <Activity />, render: <a href="#activity" /> },
    // biome-ignore-end lint/a11y/useAnchorContent: the tab renders its icon and label inside the link
    { id: "more", label: "More", icon: <Menu />, render: <button type="button" /> },
]

const meta = preview.meta({
    component: BottomNav,
    title: "Components/Bottom nav",
    tags: ["autodocs"],
    args: { items },
    parameters: { bare: true },
    globals: { viewport: { value: "mobile1", isRotated: false } },
    decorators: [
        (Story) => (
            <div className="flex min-h-[400px] flex-col justify-end">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const NoneCurrent = meta.story({
    args: { items: items.map((item) => ({ ...item, isCurrent: false })) },
})

export const WithAction = meta.story({
    args: {
        action: (
            <Button aria-label="New item" className="size-header rounded-full shadow-medium">
                <Plus />
            </Button>
        ),
    },
})

export const LongLabels = meta.story({
    args: {
        items: items.map((item) => ({ ...item, label: `${item.label} and everything else` })),
    },
})

export const DisabledTab = meta.story({
    args: {
        items: items.map((item) =>
            item.id === "tasks" ? { ...item, render: <button type="button" disabled /> } : item,
        ),
    },
})
