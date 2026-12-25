import { Layers, Plus, Settings } from "lucide-react"
import preview from "../../.storybook/preview"
import { MenuList, type MenuListRow } from "./MenuList"

const button = <button type="button" />

const rows: MenuListRow[] = [
    { id: "epics", label: "Epics", icon: <Layers />, render: button },
    { id: "settings", label: "Settings", icon: <Settings />, render: button },
    { id: "new", label: "New project", icon: <Plus />, chevron: "none", render: button },
]

const meta = preview.meta({
    component: MenuList,
    title: "Blocks/Shell/Menu list",
    globals: { viewport: { value: "mobile1", isRotated: false } },
    args: { sections: [{ id: "app", heading: "Workspace", rows }] },
})

export const Default = meta.story()

export const Expanded = meta.story({
    args: {
        sections: [
            {
                id: "projects",
                heading: "Projects",
                rows: [
                    { id: "mobile", label: "Mobile app", chevron: "expand", isExpanded: true, render: button },
                    { id: "issues", label: "Issues", icon: <Layers />, isIndented: true, render: button },
                    { id: "api", label: "API", chevron: "expand", isExpanded: false, render: button },
                ],
            },
        ],
    },
})

export const LongLabel = meta.story({
    args: {
        sections: [
            {
                id: "long",
                rows: [
                    {
                        id: "long",
                        label: "A project name so long that it can never fit on one line of a phone",
                        icon: <Layers />,
                        render: button,
                    },
                ],
            },
        ],
    },
})
