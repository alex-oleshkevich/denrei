import { Route } from "@/routes/$workspace/settings/profile"
import { type OwnedWorkspace, ProfileMockup, showInRoute } from "@/test/deletion-mockups"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const handedOver: OwnedWorkspace = { slug: "acme", name: "Acme Studio", successor_name: "Maria Lopez" }

const manyWorkspaces: OwnedWorkspace[] = [
    handedOver,
    { slug: "side-project", name: "Side project", successor_name: null },
    {
        slug: "field-operations",
        name: "Northern Hemisphere Customer Support and Field Operations",
        successor_name: "Wolfeschlegelsteinhausenbergerdorff Featherstonehaugh",
    },
    { slug: "archive", name: "Quarterly_reports_archive_2019_2026_do_not_delete_without_asking", successor_name: null },
    { slug: "globex", name: "Globex", successor_name: "Tom Becker" },
    { slug: "playground", name: "Playground", successor_name: null },
]

const meta = preview.meta({
    title: "Pages/Settings/Account deletion",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
})

export const Default = meta.story(showInRoute(Route, () => <ProfileMockup ownedWorkspaces={[handedOver]} />))

export const NoWorkspaces = meta.story(showInRoute(Route, () => <ProfileMockup ownedWorkspaces={[]} isDialogOpen />))

export const OneWorkspace = meta.story(
    showInRoute(Route, () => <ProfileMockup ownedWorkspaces={[handedOver]} isDialogOpen />),
)

export const HandoverAndTrash = meta.story(
    showInRoute(Route, () => <ProfileMockup ownedWorkspaces={manyWorkspaces.slice(0, 2)} isDialogOpen />),
)

export const ManyWorkspaces = meta.story(
    showInRoute(Route, () => <ProfileMockup ownedWorkspaces={manyWorkspaces} isDialogOpen />),
)

export const SignInNotDeleted = meta.story(
    showInRoute(Route, () => (
        <ProfileMockup
            ownedWorkspaces={manyWorkspaces.slice(0, 2)}
            error="Your sign-in could not be deleted. Try again."
            isDialogOpen
        />
    )),
)
