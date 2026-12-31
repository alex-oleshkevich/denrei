import { EmptyState, Toolbar } from "@denrei/kit/components/app/chrome"
import { LayoutGrid } from "lucide-react"
import { sampleUser } from "@/test/sample-data"
import { AppAt } from "@/test/screen-story"
import preview from "../../.storybook/preview"
import { AppFrame, AppShell } from "./AppShell"
import { PanelLayout, ShellHeader } from "./PanelLayout"
import { WorkspaceNav } from "./Sidebar"

const body = (
    <PanelLayout>
        <ShellHeader crumbs={[{ label: "Overview" }]} />
        <EmptyState
            icon={<LayoutGrid />}
            title="Nothing here yet"
            description="Page content renders inside the inset panel."
        />
    </PanelLayout>
)

const meta = preview.meta({
    component: AppShell,
    title: "Blocks/Shell/App shell",
    args: {
        workspace: { name: "Acme Studio", slug: "acme" },
        workspaces: [
            { name: "Acme Studio", slug: "acme", role: "owner" },
            { name: "Globex", slug: "globex", role: "member" },
        ],
        user: { user_id: "user-alex", name: "Alex Rivera" },
        onSignOut: () => {},
        sidebarNav: <WorkspaceNav workspace="acme" />,
        children: body,
    },
    parameters: { bare: true, docs: { story: { inline: false, iframeHeight: "600px" } } },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const WithToolbar = meta.story({
    args: {
        children: (
            <PanelLayout>
                <ShellHeader crumbs={[{ label: "Issues" }]} toolbar={<Toolbar left="Tabs" right="Filters" />} />
                <EmptyState
                    icon={<LayoutGrid />}
                    title="Nothing here yet"
                    description="Page content renders inside the inset panel."
                />
            </PanelLayout>
        ),
    },
})

export const Collapsed = meta.story({})

export const Frame = meta.story({
    render: () => (
        <AppFrame
            drawerSidebar={<nav aria-label="Demo drawer">Navigation</nav>}
            sidebar={
                <nav aria-label="Demo" className="w-[228px] shrink-0 p-3 text-fg-secondary text-ui">
                    Navigation
                </nav>
            }
        >
            {body}
        </AppFrame>
    ),
})

const mobile = { viewport: { value: "mobile1", isRotated: false } }

export const Mobile = meta.story({
    render: () => <AppAt to="/$workspace/" params={{ workspace: "acme" }} user={sampleUser} />,
    globals: mobile,
})

export const MobileDark = meta.story({ ...Mobile.input, globals: { ...mobile, theme: "dark" } })

export const MobileIssues = meta.story({
    render: () => (
        <AppAt
            to="/$workspace/projects/$key/$section"
            params={{ workspace: "acme", key: "MOB", section: "issues" }}
            user={sampleUser}
        />
    ),
    globals: mobile,
})

export const ProjectSection = meta.story({
    render: () => (
        <AppAt to="/$workspace/projects/$key/epics" params={{ workspace: "acme", key: "MOB" }} user={sampleUser} />
    ),
})

export const MobileProjectSection = meta.story({ ...ProjectSection.input, globals: mobile })

export const MobileWithBack = meta.story({
    render: () => <AppAt to="/$workspace/issue/$key" params={{ workspace: "acme", key: "MOB-1" }} user={sampleUser} />,
    globals: mobile,
})

export const SettingsDrawerHasNoWorkspaceSwitcher = meta.story({
    render: () => <AppAt to="/$workspace/settings" params={{ workspace: "acme" }} user={sampleUser} />,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const SettingsHasNoWorkspaceSwitcher = meta.story({
    render: () => <AppAt to="/$workspace/" params={{ workspace: "acme" }} user={sampleUser} />,
})
