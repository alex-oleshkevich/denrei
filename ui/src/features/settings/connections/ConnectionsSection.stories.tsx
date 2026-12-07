import { expect, fn, within } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { type ConnectionData, ConnectionsSection } from "./ConnectionsSection"

const DAY_MS = 24 * 60 * 60 * 1000
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString()
const longName = "Nightly deploy pipeline key for the staging cluster in the eu-central region with a long name"

const sampleConnections: ConnectionData[] = [
    {
        connection_id: "c-cli",
        name: "Laptop CLI",
        scope: "write",
        expires_at: inDays(29),
        created_at: "2026-12-01T09:00:00Z",
    },
    {
        connection_id: "c-ci",
        name: longName,
        scope: "read",
        expires_at: null,
        created_at: "2026-12-02T09:00:00Z",
    },
    {
        connection_id: "c-old",
        name: null,
        scope: "read",
        expires_at: inDays(-2),
        created_at: "2026-11-01T09:00:00Z",
    },
]

const onCreate = fn(async () => "dr_key_sample_secret")
const onRevoke = fn()

/** API keys and connections: expiry in plain words, revoke asks first. */
const meta = preview.meta({
    title: "Blocks/Settings/Connections",
    component: ConnectionsSection,
    parameters: { layout: "padded" },
    args: { connections: sampleConnections, onCreate, onRevoke },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Laptop CLI")).toBeVisible()
        await expect(canvas.getByText(/Expires in 29 days/)).toBeVisible()
        await expect(canvas.getByText(/Never expires/)).toBeVisible()
        await expect(canvas.getByText(/Expired/)).toBeVisible()
    },
})

export const Empty = meta.story({
    args: { connections: [] },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("No keys or connections yet")).toBeVisible()
    },
})

export const Loading = meta.story({ args: { connections: [], isLoading: true } })

export const LoadError = meta.story({
    args: { connections: [], error: "Could not load connections. Try again." },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("alert")).toHaveTextContent("Could not load connections")
    },
})

export const RevokeAsks = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Laptop CLI" }))
        await userEvent.click(await within(document.body).findByRole("menuitem", { name: "Revoke" }))
        await userEvent.click(await within(document.body).findByRole("button", { name: "Revoke" }))
        await expect(onRevoke).toHaveBeenCalledWith("c-cli")
    },
})
