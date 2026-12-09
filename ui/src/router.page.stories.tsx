import { expect, waitFor } from "storybook/test"
import type { CurrentUser } from "@/auth/queries"
import { sampleUser, sampleWorkspaces } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../.storybook/preview"

const meta = preview.meta({ title: "Pages/Routes/States", parameters: screen })

export const NotFoundInShell = meta.story({
    render: () => <AppAt to="/acme/missing" user={sampleUser} />,
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findAllByText("Page not found")).toHaveLength(2)
    },
})

export const NotFoundInShellDark = meta.story({ ...NotFoundInShell.input, globals: { theme: "dark" } })

export const NotFoundInShellMobile = meta.story({
    ...NotFoundInShell.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const NotFound = meta.story({
    render: () => <AppAt to="/sign-in/missing" user={null} />,
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByText("Page not found")).toBeVisible())
    },
})

const malformedUser = { ...sampleUser, workspaces: [{ ...sampleWorkspaces[0], name: null }] } as unknown as CurrentUser

export const ServerError = meta.story({
    render: () => <AppAt to="/acme/inbox" user={malformedUser} />,
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByText("Something went wrong")).toBeVisible())
    },
})

export const ServerErrorDark = meta.story({ ...ServerError.input, globals: { theme: "dark" } })
