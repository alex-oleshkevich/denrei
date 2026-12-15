import { expect, fn, within } from "storybook/test"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { type ConnectionData, ConnectionsSection } from "./ConnectionsSection"

const DAY_MS = 24 * 60 * 60 * 1000
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString()
const longName = "Nightly deploy pipeline key for the staging cluster in the eu-central region with a long name"

const longClientName = "Acme internal automation assistant with an unusually long registered client name"

const API = sampleProjects[0]?.project_id ?? ""
const MOB = sampleProjects[1]?.project_id ?? ""
const PAY = sampleProjects[2]?.project_id ?? ""
const GONE = "01900000-0000-7000-8000-0000000000ff"

const sampleConnections: ConnectionData[] = [
    {
        connection_id: "c-cli",
        project_ids: [PAY],
        name: "Laptop CLI",
        client_name: null,
        scope: "write",
        expires_at: inDays(29),
        created_at: "2026-12-01T09:00:00Z",
    },
    {
        connection_id: "c-ci",
        project_ids: null,
        name: longName,
        client_name: null,
        scope: "read",
        expires_at: null,
        created_at: "2026-12-02T09:00:00Z",
    },
    {
        connection_id: "c-old",
        project_ids: [GONE],
        name: null,
        client_name: null,
        scope: "read",
        expires_at: inDays(-2),
        created_at: "2026-11-01T09:00:00Z",
    },
    {
        connection_id: "c-oauth",
        project_ids: [API, MOB],
        name: null,
        client_name: longClientName,
        scope: "write",
        expires_at: null,
        created_at: "2026-12-03T09:00:00Z",
    },
    {
        connection_id: "c-oauth-short",
        project_ids: null,
        name: null,
        client_name: "LT client",
        scope: "read",
        expires_at: null,
        created_at: "2026-12-04T09:00:00Z",
    },
    {
        connection_id: "c-runner",
        project_ids: null,
        name: null,
        client_name: "Denrei Runner",
        agent_name: "Builder",
        scope: "write",
        expires_at: null,
        created_at: "2026-12-05T09:00:00Z",
    },
]

const longProjects = ["one", "two", "three"].map((word, index) => ({
    key: `LP${index}`,
    hue: "teal" as const,
    project_id: `01900000-0000-7000-8000-00000000c0${index}`,
    name: `Project ${word} with an extremely long title that must truncate`,
}))

const onCreate = fn(async () => "dr_key_sample_secret")
const onRevoke = fn()
const onEditProjects = fn(async () => undefined)

/** API keys and connections: expiry in plain words, revoke asks first. */
const meta = preview.meta({
    title: "Blocks/Settings/Connections",
    component: ConnectionsSection,
    parameters: { layout: "padded" },
    args: { connections: sampleConnections, projects: sampleProjects, onCreate, onEditProjects, onRevoke },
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
        await expect(canvas.getByText("Payments")).toBeVisible()
        await expect(canvas.getByText("No projects")).toBeVisible()
        await expect(canvas.getAllByText(/All projects/)[0]).toBeVisible()
        await expect(canvas.getAllByText(/Never expires/)[0]).toBeVisible()
        await expect(canvas.getByText(/Expired/)).toBeVisible()
        await expect(canvas.getByText("LT client")).toBeVisible()
        await expect(canvas.getByText(longClientName)).toBeVisible()
    },
})

export const RunnerRow = meta.story({
    play: async ({ canvas, userEvent }) => {
        await expect(canvas.getByText("Denrei Runner")).toBeVisible()
        await expect(canvas.getByText("Acts as Builder")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Denrei Runner (Builder)" }))
        const menu = within(document.body)
        await expect(await menu.findByRole("menuitem", { name: "Revoke" })).toBeVisible()
        await expect(menu.queryByRole("menuitem", { name: "Edit projects" })).toBeNull()
    },
})

export const ManyLongProjects = meta.story({
    args: {
        connections: [
            {
                connection_id: "c-long",
                project_ids: longProjects.map((project) => project.project_id),
                name: "Laptop CLI",
                client_name: null,
                scope: "write",
                expires_at: null,
                created_at: "2026-12-01T09:00:00Z",
            },
        ],
        projects: longProjects,
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText(/Project one/)).toHaveAttribute("title")
    },
})

export const LongProjectsKeepExpiry = meta.story({
    args: {
        connections: [
            {
                connection_id: "c-expired",
                project_ids: longProjects.map((project) => project.project_id),
                name: "Laptop CLI",
                client_name: null,
                scope: "write",
                expires_at: inDays(-2),
                created_at: "2026-12-01T09:00:00Z",
            },
        ],
        projects: longProjects,
    },
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvas }) => {
        const expiry = canvas.getByText(/Expired/)
        await expect(expiry.scrollWidth).toBeLessThanOrEqual(expiry.clientWidth)
    },
})

export const Empty = meta.story({
    args: { connections: [] },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("No API keys yet")).toBeVisible()
        await expect(canvas.getAllByRole("button", { name: "New API key" })).toHaveLength(2)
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

export const EditsProjects = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Laptop CLI" }))
        await userEvent.click(await within(document.body).findByRole("menuitem", { name: "Edit projects" }))
        const dialog = await within(document.body).findByRole("dialog", { name: "Projects for Laptop CLI" })
        await userEvent.click(within(dialog).getByRole("button", { name: /^Projects: / }))
        await userEvent.click(await within(document.body).findByRole("option", { name: /^All projects/ }))
        await userEvent.click(within(dialog).getByRole("button", { name: "Save" }))
        await expect(onEditProjects).toHaveBeenCalledWith("c-cli", null)
    },
})
