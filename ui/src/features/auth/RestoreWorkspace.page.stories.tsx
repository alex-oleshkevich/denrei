import { Route } from "@/routes/new"
import { type DeletedWorkspace, NewWorkspaceMockup, showInRoute } from "@/test/deletion-mockups"
import { sampleUser, sampleUserWithoutWorkspace } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const acme: DeletedWorkspace = { slug: "acme", name: "Acme Studio", restorable_until: "January 19" }

const severalWorkspaces: DeletedWorkspace[] = [
    acme,
    {
        slug: "field-operations",
        name: "Northern Hemisphere Customer Support and Field Operations",
        restorable_until: "January 3",
    },
]

const meta = preview.meta({
    title: "Pages/Auth/Restore workspace",
    parameters: screen,
    render: () => <AppAt to={Route.to} user={sampleUserWithoutWorkspace} />,
})

export const DeletedWorkspaceListed = meta.story(
    showInRoute(Route, () => <NewWorkspaceMockup deletedWorkspaces={[acme]} />),
)

export const NoDeletedWorkspace = meta.story(showInRoute(Route, () => <NewWorkspaceMockup />))

export const SeveralDeleted = meta.story(
    showInRoute(Route, () => <NewWorkspaceMockup deletedWorkspaces={severalWorkspaces} />),
)

export const HasAnotherWorkspace = meta.story({
    ...showInRoute(Route, () => <NewWorkspaceMockup deletedWorkspaces={[acme]} hasWorkspaces />),
    render: () => <AppAt to={Route.to} user={sampleUser} />,
})

export const DeleteAccountDialog = meta.story(
    showInRoute(Route, () => <NewWorkspaceMockup deletedWorkspaces={[acme]} isDialogOpen />),
)
