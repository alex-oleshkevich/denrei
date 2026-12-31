import { fn } from "storybook/test"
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
    close_on_merge: true,
    require_passed_criteria: true,
    wake_on_ci_errors: false,
    wake_on_reviews: false,
    repositories: [],
    project_id: `01900000-0000-7000-8000-00000000c0${index}`,
    name: `Project ${word} with an extremely long title that must truncate`,
    version_scheme: "none" as const,
    calver_format: "YYYYMMDD.PATCH",
}))

const onCreate = fn(async () => "dr_key_sample_secret")
const onRotate = fn(async () => "dr_key_sample")
const onRevoke = fn()
const onEditProjects = fn(async () => undefined)

/** API keys and connections: expiry in plain words, revoke asks first. */
const meta = preview.meta({
    title: "Blocks/Settings/Connections",
    component: ConnectionsSection,
    parameters: { layout: "padded" },
    args: { connections: sampleConnections, projects: sampleProjects, onCreate, onEditProjects, onRotate, onRevoke },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const RunnerRow = meta.story({})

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
})

export const Empty = meta.story({
    args: { connections: [] },
})

export const Loading = meta.story({ args: { connections: [], isLoading: true } })

export const LoadError = meta.story({
    args: { connections: [], error: "Could not load connections. Try again." },
})

export const RevokeAsks = meta.story({})

export const EditsProjects = meta.story({})
