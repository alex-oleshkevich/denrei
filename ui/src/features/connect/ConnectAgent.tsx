import { CopyButton } from "@denrei/kit/components/app/copy-button"

export type ConnectAgentProps = { mcpUrl: string }

type SnippetProps = { title: string; text: string }

function Snippet({ title, text }: SnippetProps) {
    return (
        <section className="flex flex-col gap-1.5">
            <h2 className="font-medium text-fg-primary text-ui">{title}</h2>
            <div className="flex items-center gap-1.5 rounded-lg bg-band py-1.5 pr-1.5 pl-3">
                <code className="min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-fg-secondary text-meta">
                    {text}
                </code>
                <CopyButton text={text} what={title} />
            </div>
        </section>
    )
}

export function ConnectAgent({ mcpUrl }: ConnectAgentProps) {
    return (
        <div className="mx-auto flex w-full max-w-xl flex-col gap-5 p-6 text-ui">
            <p className="text-fg-secondary">Connect an AI agent so it can read and update issues here.</p>
            <Snippet title="MCP URL" text={mcpUrl} />
            <Snippet title="Claude Code" text={`claude mcp add --transport http denrei ${mcpUrl}`} />
            <Snippet title="Codex" text={`codex mcp add denrei --url ${mcpUrl}\ncodex mcp login denrei`} />
            <p className="text-fg-tertiary">
                Your agent opens a browser for you to sign in. In Claude Code, run /mcp to start.
            </p>
        </div>
    )
}
