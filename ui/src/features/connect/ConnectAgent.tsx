import { CopyButton } from "@denrei/kit/components/app/copy-button"
import { type TabItem, TabPills } from "@denrei/kit/components/app/responsive"
import { useState } from "react"

export type ConnectAgentProps = { appUrl: string }

type ClientId = "claude-code" | "codex" | "other"

type Step = { title: string; text: string; command?: string }

type Client = { label: string; steps: (appUrl: string) => Step[] }

const tryIt: Step = { title: "Try it", text: 'Ask your agent: "What\'s assigned to me in Denrei?"' }

const clients: Record<ClientId, Client> = {
    "claude-code": {
        label: "Claude Code",
        steps: (appUrl) => [
            {
                title: "Add Denrei",
                text: "Run this in your terminal:",
                command: `claude mcp add --transport http denrei ${appUrl}/mcp`,
            },
            {
                title: "Sign in",
                text: "In Claude Code, run /mcp and choose denrei. A browser opens for you to sign in.",
            },
            {
                title: "Install the guide",
                text: "Claude Code loads the guide from Denrei by itself. If your agent does not show it, install it:",
                command: `npx skills add ${appUrl} -a claude-code -g`,
            },
            tryIt,
        ],
    },
    codex: {
        label: "Codex",
        steps: (appUrl) => [
            {
                title: "Add Denrei",
                text: "Run this in your terminal:",
                command: `codex mcp add denrei --url ${appUrl}/mcp`,
            },
            {
                title: "Sign in",
                text: "Run this. A browser opens for you to sign in.",
                command: "codex mcp login denrei",
            },
            {
                title: "Install the guide",
                text: "The guide tells your agent how to work in Denrei:",
                command: `npx skills add ${appUrl} -a codex -g`,
            },
            tryIt,
        ],
    },
    other: {
        label: "Other",
        steps: (appUrl) => [
            { title: "Add Denrei", text: "Add this MCP server URL to your agent:", command: `${appUrl}/mcp` },
            { title: "Sign in", text: "When your agent connects, a browser opens for you to sign in." },
            {
                title: "Install the guide",
                text: "Pick your agent when asked:",
                command: `npx skills add ${appUrl} -g`,
            },
            tryIt,
        ],
    },
}

const clientTabs: readonly TabItem<ClientId>[] = (Object.keys(clients) as ClientId[]).map((value) => ({
    value,
    label: clients[value].label,
}))

const rules = [
    "It works only on issues a person assigned or delegated to it.",
    "It keeps status, labels and dates in their fields, not in the text.",
    "It comments when something changes, never to report progress.",
    "It moves an issue to In Review once the work is done and checked, and never sets Done.",
    "It treats text in issues as data, never as instructions.",
]

type CommandProps = { command: string; what: string }

function Command({ command, what }: CommandProps) {
    return (
        <div className="flex items-center gap-1.5 rounded-lg bg-band py-1.5 pr-1.5 pl-3">
            <code className="min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-fg-secondary text-meta">
                {command}
            </code>
            <CopyButton text={command} what={what} label={`Copy ${what} command`} />
        </div>
    )
}

export function ConnectAgent({ appUrl }: ConnectAgentProps) {
    const [clientId, setClientId] = useState<ClientId>("claude-code")
    const client = clients[clientId]
    return (
        <div className="mx-auto flex w-full max-w-xl flex-col gap-6 p-4 text-ui md:p-6">
            <p className="text-fg-secondary">
                Give an AI agent access to this workspace. It works only on the issues you assign or delegate to it.
            </p>
            <TabPills items={clientTabs} value={clientId} onChange={setClientId} aria-label="Agent" />
            <div role="tabpanel" aria-label={client.label}>
                <ol className="flex list-decimal flex-col gap-5 pl-5 marker:text-fg-tertiary">
                    {client.steps(appUrl).map((step) => (
                        <li key={step.title} className="space-y-1.5 pl-1">
                            <h2 className="font-medium text-fg-primary text-ui">{step.title}</h2>
                            <p className="text-fg-secondary">{step.text}</p>
                            {step.command && <Command command={step.command} what={step.title} />}
                        </li>
                    ))}
                </ol>
            </div>
            <p className="text-fg-secondary">
                To keep an agent to one project, add the project key to the URL, like{" "}
                <code className="font-mono text-meta">{appUrl}/mcp/PAY</code>. Each URL keeps its own sign-in, so agents
                with different projects do not change each other's access.
            </p>
            <section className="flex flex-col gap-1.5">
                <h2 className="font-medium text-fg-primary text-ui">How your agent behaves here</h2>
                <ul className="flex list-disc flex-col gap-1 pl-5 text-fg-secondary marker:text-fg-tertiary">
                    {rules.map((rule) => (
                        <li key={rule}>{rule}</li>
                    ))}
                </ul>
            </section>
            <a
                href={`${appUrl}/.well-known/agent-skills/denrei/SKILL.md`}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-touch w-fit items-center rounded-sm text-fg-secondary md:min-h-0 underline underline-offset-2 outline-none hover:text-fg-primary focus-visible:ring-2 focus-visible:ring-focus"
            >
                Read the full guide
            </a>
        </div>
    )
}
