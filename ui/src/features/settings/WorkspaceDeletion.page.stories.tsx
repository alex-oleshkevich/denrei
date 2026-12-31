import { Route } from "@/routes/$workspace/settings/workspace"
import { showInRoute, WorkspaceSettingsMockup } from "@/test/deletion-mockups"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const LONG_NAME = "Northern Hemisphere Customer Support and Field Operations"

const meta = preview.meta({
    title: "Pages/Settings/Workspace deletion",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
})

export const Owner = meta.story(showInRoute(Route, () => <WorkspaceSettingsMockup workspaceName="Acme Studio" />))

export const Admin = meta.story(
    showInRoute(Route, () => <WorkspaceSettingsMockup workspaceName="Acme Studio" isOwner={false} />),
)

export const DeleteDialog = meta.story(
    showInRoute(Route, () => <WorkspaceSettingsMockup workspaceName="Acme Studio" isDialogOpen />),
)

export const DeleteDialogLongName = meta.story(
    showInRoute(Route, () => <WorkspaceSettingsMockup workspaceName={LONG_NAME} isDialogOpen />),
)
