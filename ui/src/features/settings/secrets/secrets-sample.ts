import { sampleEnvironments, staging } from "@/features/environments/environments-sample"
import type { Provider, Secret, SecretOptions } from "./secret-dialogs"

export const vault: Provider = { id: "vault", name: "Team vault", kind: "vault", url: "https://vault.example.com" }
export const onePassword: Provider = { id: "one", name: "Shared accounts", kind: "1password", url: null }
export const longProvider: Provider = {
    id: "long",
    name: "Production credentials vault for the payments and billing platform team",
    kind: "vault",
    url: "https://vault.payments-and-billing.internal.example.com:8200",
}
export const agent = {
    user_id: "agent",
    name: "Release agent",
    kind: "agent",
    status: "active",
    email: "agent@example.com",
    role: "member",
    joined_at: "2026-03-10T11:40:00Z",
}
export const options: SecretOptions = {
    providers: [vault, onePassword],
    agents: [agent],
    environments: sampleEnvironments,
}
export const projectSecret: Secret = {
    id: "github",
    name: "GITHUB_TOKEN",
    description: "Read pull requests",
    scope: "project",
    pattern: null,
    environment_id: null,
    mode: "proxy",
    hosts: ["api.github.com"],
    agent_ids: [agent.user_id],
    provider_id: onePassword.id,
}
export const patternSecret: Secret = {
    ...projectSecret,
    id: "db",
    name: "DATABASE_URL",
    description: "Test data",
    scope: "pattern",
    pattern: "preview-*",
    provider_id: vault.id,
    mode: "direct",
    hosts: [],
}
export const exactSecret: Secret = {
    ...patternSecret,
    id: "stage",
    scope: "exact",
    pattern: null,
    environment_id: staging.environment_id,
    provider_id: null,
}
export const previewSecret: Secret = {
    ...projectSecret,
    id: "preview",
    name: "STRIPE_KEY",
    description: "Test payments",
    scope: "previews",
    hosts: ["api.stripe.com"],
    agent_ids: [],
}
export const longSecret: Secret = {
    ...projectSecret,
    id: "long",
    name: "PAYMENTS_PROVIDER_WEBHOOK_SIGNING_SECRET_FOR_THE_EUROPEAN_REGION",
    description: "Verify webhook signatures from the payments provider in staging and every preview",
    provider_id: longProvider.id,
}
const access = {
    agent_id: agent.user_id,
    session_id: "01900000-0000-7000-8000-000000000033",
    created_at: "2026-04-04T15:40:00Z",
}
export const accessRows = [
    { ...access, id: "a1", secret_id: projectSecret.id, operation: "resolve", result: "allowed" },
    { ...access, id: "a2", secret_id: null, operation: "get", result: "failed" },
    { ...access, id: "a3", secret_id: longSecret.id, operation: "get", result: "allowed" },
]
