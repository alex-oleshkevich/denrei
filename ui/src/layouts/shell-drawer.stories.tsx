import preview from "../../.storybook/preview"
import { ShellDrawerProvider, SidebarToggle } from "./shell-drawer"

/** The menu button opens the navigation drawer below `lg`; `lg:inline-flex` keeps the button visible at story width. */
const meta = preview.meta({
    component: ShellDrawerProvider,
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
