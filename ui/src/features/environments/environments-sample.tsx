import type { PersonData } from "@denrei/kit/components/app/people"
import { sampleMembers, samplePeople, sampleProjects } from "@/test/sample-data"
import type {
    DeploymentData,
    DeploymentDetail,
    DeploymentStatus,
    EnvironmentData,
    IssueEnvironmentData,
    IssueRef,
} from "./environments-data"

const MS_PER_MINUTE = 60_000
const MINUTES_PER_HOUR = 60
const MOB = (sampleProjects[1] as { project_id: string }).project_id

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * MS_PER_MINUTE).toISOString()
const hoursAgo = (hours: number) => minutesAgo(hours * MINUTES_PER_HOUR)

const [, grace, alan] = sampleMembers.map((member) => member.user_id)

export const sampleActors: Record<string, PersonData> = Object.fromEntries(
    sampleMembers.map((member, index) => [member.user_id, samplePeople[index] as PersonData]),
)

// biome-ignore lint/a11y/useAnchorContent: the block renders the anchor's text
export const sampleIssueLink = (issue: IssueRef) => <a href={`#${issue.issue_key}`} />

export const LONG_NAME = "Customer acceptance for the regional payments rollout in Europe and Asia"
export const LONG_URL = "https://customer-acceptance-regional-payments-rollout.eu-west-1.preview.example.com/app"
export const SAMPLE_ERROR = `=> [web build 6/9] RUN cargo build --release --locked
error[E0425]: cannot find value \`next_attempt\` in this scope
  --> src/jobs/deliver_webhook.rs:88:21
   |
88 |     schedule_retry(next_attempt, delivery_id);
   |                    ^^^^^^^^^^^^ not found in this scope
error: could not compile \`denrei\` (bin "denrei") due to 1 previous error`

const issueRef = (number: number, title: string): IssueRef => ({
    issue_id: `i${number}`,
    issue_key: `MOB-${number}`,
    title,
})

export const sampleIssueRefs = [
    issueRef(586, "Remove low-value tests"),
    issueRef(542, "Tighten the test rule"),
    issueRef(539, "Cancel the older run on every branch"),
    issueRef(327, "Let agents attach files and links to an issue"),
    issueRef(97, "Let a runner clone a project's repositories"),
]

const deployment = (
    deployment_id: string,
    environment_id: string,
    status: DeploymentStatus,
    minutes: number,
    changes: Partial<DeploymentDetail> = {},
): DeploymentDetail => ({
    deployment_id,
    environment_id,
    status,
    ref: "main",
    sha: `${deployment_id}a91f2c04de55b7`,
    error: null,
    log_url: status === "requested" ? null : `https://ci.example.com/runs/${deployment_id}`,
    actor_id: grace ?? null,
    created_at: minutesAgo(minutes),
    started_at: status === "requested" ? null : minutesAgo(minutes - 1),
    finished_at: status === "succeeded" || status === "failed" ? minutesAgo(minutes - 4) : null,
    issues: [],
    ...changes,
})

const environment = (
    environment_id: string,
    name: string,
    latest: DeploymentData | null,
    live: DeploymentData | null,
    changes: Partial<EnvironmentData> = {},
): EnvironmentData => ({
    environment_id,
    project_id: MOB,
    name,
    url: `https://${name.toLowerCase()}.example.com`,
    pull_request_url: null,
    issue: null,
    latest_deployment: latest,
    live_deployment: live,
    created_at: hoursAgo(400),
    updated_at: hoursAgo(2),
    ...changes,
})

const productionLive = deployment("eece4bb", "e1", "succeeded", 120, { issues: sampleIssueRefs.slice(0, 2) })
const stagingLive = deployment("8b08b1b", "e2", "succeeded", 26 * MINUTES_PER_HOUR)
const stagingFailed = deployment("7be2c10", "e2", "failed", 12, {
    ref: "release/3.2",
    error: SAMPLE_ERROR,
    actor_id: alan ?? null,
})
const developmentRunning = deployment("c116569", "e3", "running", 3, { actor_id: null })
const qaRequested = deployment("4d1c2aa", "e4", "requested", 1, { sha: null, ref: "feature/offline-sync" })
const preview97 = deployment("90ab17e", "p97", "succeeded", 45, { ref: "runner-clone", actor_id: null })
const preview99 = deployment("11f02cd", "p99", "running", 2, { ref: "mention-wake", actor_id: null })
const preview95 = deployment("1f0a9d3", "p95", "failed", 14, { ref: "webhooks", actor_id: null, error: SAMPLE_ERROR })

export const production = environment("e1", "Production", productionLive, productionLive)
export const staging = environment("e2", "Staging", stagingFailed, stagingLive)
export const development = environment("e3", "Development", developmentRunning, null)
export const qa = environment("e4", "QA", qaRequested, null)
export const sandbox = environment("e5", "Sandbox", null, null, { url: null })

const preview = (number: number, latest: DeploymentData, live: DeploymentData | null, issue: IssueRef | null) =>
    environment(`p${number}`, `pr-${number}`, latest, live, {
        url: live && `https://pr-${number}.preview.example.com`,
        pull_request_url: `https://github.com/acme/mobile/pull/${number}`,
        issue,
    })

export const livePreview = preview(97, preview97, preview97, sampleIssueRefs[4] ?? null)
export const runningPreview = preview(99, preview99, null, issueRef(99, "Wake an agent on a pull request mention"))
export const failedPreview = preview(95, preview95, null, null)

export const sampleEnvironments = [
    production,
    staging,
    development,
    qa,
    sandbox,
    livePreview,
    runningPreview,
    failedPreview,
]

export const longEnvironment = environment("e9", LONG_NAME, productionLive, productionLive, { url: LONG_URL })

export const productionHistory: DeploymentDetail[] = [
    productionLive,
    deployment("a3c9e01", "e1", "canceled", 125),
    deployment("5e2b7d9", "e1", "failed", 180, {
        ref: "v3.2.0-rc.1",
        error: "Health check failed: GET /healthz answered 503 three times in 30 s.",
    }),
    deployment("8b08b1b", "e1", "succeeded", 26 * MINUTES_PER_HOUR, { issues: sampleIssueRefs.slice(2, 4) }),
    deployment("2c41f8a", "e1", "succeeded", 50 * MINUTES_PER_HOUR, { actor_id: alan ?? null, issues: [] }),
]

export const stagingHistory: DeploymentDetail[] = [
    { ...stagingFailed, issues: [] },
    { ...stagingLive, issues: sampleIssueRefs.slice(0, 3) },
]

export const sampleHistory: DeploymentDetail[] = [
    ...productionHistory,
    ...stagingHistory,
    ...[developmentRunning, qaRequested, preview97, preview99, preview95],
]

const onIssue = (environments: readonly EnvironmentData[]): IssueEnvironmentData[] =>
    environments.map((item) => ({ ...item, project_key: "MOB" }))

export const sampleIssueEnvironments = onIssue([livePreview, production, staging, development])
export const issuePreviews = onIssue([livePreview, runningPreview, failedPreview])
export const longIssueEnvironments = onIssue([longEnvironment])
