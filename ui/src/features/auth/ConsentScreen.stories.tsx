import { expect, fn, waitFor } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { ConsentInvalidScreen, ConsentLoadingScreen, ConsentScreen } from "./ConsentScreen"

const meta = preview.meta({
    component: ConsentScreen,
    title: "Blocks/Auth/Consent",
    args: {
        clientName: "Claude Code",
        redirectHost: "127.0.0.1:8080",
        canWrite: true,
        workspaces: [
            { slug: "acme", name: "Acme Studio" },
            { slug: "labs", name: "Labs" },
        ],
        workspace: "acme",
        onWorkspaceChange: fn(),
        onDecide: fn(async () => undefined),
    },
})

export const Allow = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Allow" }))
        await expect(args.onDecide).toHaveBeenCalledWith({
            workspace: "acme",
            scope: "write",
            allow: true,
        })
    },
})

export const ReadOnlyRequest = meta.story({
    args: { canWrite: false },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("option", { name: "Read and write" })).toBeNull()
    },
})

export const Deny = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Deny" }))
        await expect(args.onDecide).toHaveBeenCalledWith(expect.objectContaining({ allow: false }))
    },
})

export const Refused = meta.story({
    args: {
        onDecide: fn(async () => {
            throw new ApiError(400, "Not Found")
        }),
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Allow" }))
        await waitFor(() => expect(canvas.getByText("Not Found")).toBeVisible())
    },
})

export const Loading = meta.story({
    render: () => <ConsentLoadingScreen />,
})

export const InvalidRequest = meta.story({
    render: () => <ConsentInvalidScreen />,
})

export const FirstPartyWithNotice = meta.story({
    args: {
        redirectHost: undefined,
        unverified: false,
        notice: "Only allow this if you just ran denrei login yourself.",
    },
    play: async ({ canvas }) => {
        await expect(canvas.queryByText("Unverified app")).toBeNull()
        await expect(canvas.getByText(/Only allow this if you just ran/)).toBeVisible()
    },
})
