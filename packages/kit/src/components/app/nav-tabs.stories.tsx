import { BookOpen, CircleCheck, FileText, Inbox, Settings } from "lucide-react"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { NavTabs, type NavTabsItem } from "./nav-tabs"

const items: NavTabsItem[] = [
    // biome-ignore-start lint/a11y/useAnchorContent: the tab renders its icon and label inside the link
    { id: "inbox", label: "Inbox", icon: <Inbox />, render: <a href="#inbox" /> },
    { id: "tasks", label: "Tasks", icon: <CircleCheck />, render: <a href="#tasks" />, isCurrent: true },
    { id: "docs", label: "Documents", icon: <FileText />, render: <a href="#docs" /> },
    { id: "guides", label: "Guides", icon: <BookOpen />, render: <a href="#guides" /> },
    // biome-ignore-end lint/a11y/useAnchorContent: the tab renders its icon and label inside the link
]

const meta = preview.meta({
    component: NavTabs,
    title: "Components/Nav tabs",
    tags: ["autodocs"],
    args: { "aria-label": "Sections", items },
    parameters: { bare: true },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Narrow = meta.story({
    decorators: [
        (Story) => (
            <div className="w-64">
                <Story />
            </div>
        ),
    ],
})

export const WithEnd = meta.story({
    args: {
        end: (
            <Button variant="ghost" size="icon-sm" aria-label="Settings">
                <Settings />
            </Button>
        ),
    },
})
