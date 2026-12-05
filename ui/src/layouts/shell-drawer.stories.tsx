import preview from "../../.storybook/preview"
import { ShellDrawerProvider, SidebarToggle } from "./shell-drawer"

const meta = preview.meta({
    component: ShellDrawerProvider,
    title: "Blocks/Shell/Mobile drawer",
    args: {
        drawer: (
            <nav aria-label="Demo" className="p-3 text-fg-secondary text-ui">
                Navigation
            </nav>
        ),
        children: <SidebarToggle className="lg:inline-flex" />,
    },
})

export const Default = meta.story()
