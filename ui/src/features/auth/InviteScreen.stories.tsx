import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { type InvitationPreview, InviteLoadingScreen, InviteScreen, InviteUnavailableScreen } from "./InviteScreen"

const invitation: InvitationPreview = {
    workspace: { name: "Acme Studio", slug: "acme" },
    email: "sample.user@example.com",
    role: "member",
    invited_by_name: "Mira Kowal",
}

const meta = preview.meta({
    title: "Blocks/Auth/Invite",
    component: InviteScreen,
    args: {
        invitation,
        viewer: null,
        signupOpen: true,
        returnTo: "/invite/sample-token",
        onAccept: fn(async () => undefined),
        onSignOut: fn(),
    },
})

export const SignedOut = meta.story()

export const Matching = meta.story({ args: { viewer: { email: "sample.user@example.com" } } })

export const OtherEmail = meta.story({ args: { viewer: { email: "someone.else@example.com" } } })

export const Loading = meta.story({ render: () => <InviteLoadingScreen /> })

export const Unavailable = meta.story({ render: () => <InviteUnavailableScreen /> })
