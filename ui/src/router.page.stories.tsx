import { expect } from "storybook/test"
import type { CurrentUser } from "@/auth/queries"
import { sampleUser, sampleWorkspaces } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../.storybook/preview"

/** The router's fallbacks: an unknown URL and a page whose guard fails. */
const meta = preview.meta({ title: "Pages/Routes/States", parameters: screen })

/** Inside a workspace the sidebar stays and the panel says the page is missing. */
export const NotFoundInShell = meta.story({
    render: () => <AppAt to="/acme/missing" user={sampleUser} />,
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Page not found")).toBeVisible()
    },
})

export const NotFoundInShellDark = meta.story({ ...NotFoundInShell.input, globals: { theme: "dark" } })

export const NotFoundInShellMobile = meta.story({
    ...NotFoundInShell.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

/** Outside a workspace the message covers the window. */
export const NotFound = meta.story({
    render: () => <AppAt to="/sign-in/missing" user={null} />,
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Page not found")).toBeVisible()
    },
})

/** The server answered something the page cannot read (a workspace without a name), so the shell fails to render. */
const malformedUser = { ...sampleUser, workspaces: [{ ...sampleWorkspaces[0], name: null }] } as unknown as CurrentUser

export const ServerError = meta.story({
    render: () => <AppAt to="/acme/inbox" user={malformedUser} />,
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Something went wrong")).toBeVisible()
    },
})

export const ServerErrorDark = meta.story({ ...ServerError.input, globals: { theme: "dark" } })
