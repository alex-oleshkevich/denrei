import { useState } from "react"
import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import type { ToolCall } from "./sessions-data"
import { ToolRow, type ToolRowProps } from "./tool-views"

const LONG_OUTPUT_LINES = 200
// The GitHub shiki themes of the registry highlighter fall to 4.49:1 for a few token colors.
const NO_CONTRAST_CHECK = { a11y: { config: { rules: [{ id: "color-contrast", enabled: false }] } } }

const toolCall = (call: Partial<ToolCall> & Pick<ToolCall, "title" | "kind">): ToolCall => ({
    status: "completed",
    content: [],
    locations: [],
    is_truncated: false,
    ...call,
})

const readTool = toolCall({
    title: "Read src/auth/LoginForm.tsx",
    kind: "read",
    locations: [{ path: "src/auth/LoginForm.tsx", line: 1 }],
    content: [
        {
            type: "text",
            text: "export function LoginForm() {\n    const ref = useRef<HTMLFormElement>(null)\n    const onClick = () => ref.current?.requestSubmit()\n    return <form ref={ref}><button onClick={onClick}>Sign in</button></form>\n}\n",
        },
    ],
})

const executeTool = toolCall({
    title: "Run pnpm vitest run src/auth",
    kind: "execute",
    content: [
        {
            type: "text",
            text: "RUN  v3.2.4 /work/mobile\n ✓ src/auth/LoginForm.test.tsx (3 tests)\n Tests  3 passed (3)\n",
        },
    ],
})

function StatefulRow(args: ToolRowProps) {
    const [open, setOpen] = useState(args.open)
    return (
        <ToolRow
            {...args}
            open={open}
            onOpenChange={(next) => {
                args.onOpenChange(next)
                setOpen(next)
            }}
        />
    )
}

const meta = preview.meta({
    title: "Blocks/Sessions/ToolViews",
    component: ToolRow,
    tags: ["autodocs"],
    args: { tool: readTool, open: false, onOpenChange: fn() },
    render: (args) => <StatefulRow {...args} />,
    decorators: [
        (Story) => (
            <div className="@container max-w-xl p-4">
                <Story />
            </div>
        ),
    ],
})

export const Read = meta.story({
    parameters: NO_CONTRAST_CHECK,
    play: async ({ canvas, canvasElement, userEvent }) => {
        await expect(canvasElement.querySelector("pre")).toBeNull()
        await userEvent.click(canvas.getByText("Read src/auth/LoginForm.tsx"))
        await expect(await canvas.findByText("src/auth/LoginForm.tsx")).toBeVisible()
        await expect(canvasElement.querySelector("pre")?.textContent).toContain("export function LoginForm")
    },
})

export const Edit = meta.story({
    args: {
        open: true,
        tool: toolCall({
            title: "Edit src/auth/LoginForm.tsx",
            kind: "edit",
            content: [
                {
                    type: "diff",
                    path: "src/auth/LoginForm.tsx",
                    old_text: "const onClick = () => ref.current?.requestSubmit()",
                    new_text:
                        "const onClick = () => (ref.current?.requestSubmit ? ref.current.requestSubmit() : ref.current?.submit())",
                },
            ],
        }),
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("src/auth/LoginForm.tsx")).toBeVisible()
        await expect(canvas.getByText("−")).toBeVisible()
        await expect(canvas.getByText("+")).toBeVisible()
    },
})

export const Execute = meta.story({
    args: { tool: executeTool },
    play: async ({ canvas, userEvent }) => {
        canvas.getByRole("button", { name: /Run pnpm vitest/ }).focus()
        await userEvent.keyboard("{Enter}")
        await expect(await canvas.findByText(/Tests 3 passed/)).toBeVisible()
    },
})

export const ExecuteFencedOutput = meta.story({
    args: {
        open: true,
        tool: toolCall({
            title: "Run ls",
            kind: "execute",
            content: [{ type: "text", text: "```console\nREADME.md\napp.py\n```" }],
        }),
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/README\.md/)).toBeVisible()
        await expect(canvas.getByText(/README\.md/).textContent).not.toContain("```")
    },
})

export const Search = meta.story({
    args: {
        open: true,
        tool: toolCall({
            title: "Search for requestSubmit in src",
            kind: "search",
            content: [
                {
                    type: "text",
                    text: "src/auth/LoginForm.tsx:3: const onClick = () => ref.current?.requestSubmit()\nsrc/auth/LoginForm.test.tsx:12: expect(form.requestSubmit).toHaveBeenCalled()",
                },
            ],
        }),
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findAllByRole("listitem")).toHaveLength(2)
    },
})

export const Fetch = meta.story({
    args: {
        open: true,
        tool: toolCall({
            title: "Fetch caniuse requestSubmit",
            kind: "fetch",
            content: [{ type: "text", text: "HTMLFormElement.requestSubmit: Safari 16 and up." }],
        }),
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/Safari 16 and up/)).toBeVisible()
    },
})

export const Think = meta.story({
    args: {
        open: true,
        tool: toolCall({
            title: "Think about the fallback",
            kind: "think",
            content: [{ type: "text", text: "A shim keeps one code path." }],
        }),
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("A shim keeps one code path.")).toBeVisible()
    },
})

export const Other = meta.story({
    args: {
        open: true,
        tool: toolCall({
            title: "Ask the issue tracker for MOB-12",
            kind: "other",
            content: [{ type: "text", text: "MOB-12: Login button does nothing on Safari. Status: In Progress." }],
        }),
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/Status: In Progress/)).toBeVisible()
    },
})

export const DeleteMoveSwitchMode = meta.story({
    render: () => (
        <div className="flex flex-col gap-2">
            {(["delete", "move", "switch_mode"] as const).map((kind) => (
                <ToolRow
                    key={kind}
                    open
                    onOpenChange={fn()}
                    tool={toolCall({
                        title: `A ${kind} action`,
                        kind,
                        content: [{ type: "text", text: `Done: ${kind}` }],
                    })}
                />
            ))}
        </div>
    ),
    play: async ({ canvas }) => {
        for (const kind of ["delete", "move", "switch_mode"])
            await expect(await canvas.findByText(`Done: ${kind}`)).toBeVisible()
    },
})

export const Pending = meta.story({
    args: { tool: { ...executeTool, status: "pending", content: [] } },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Run pnpm vitest run src/auth")).toBeVisible()
        await expect(canvas.queryByRole("button")).toBeNull()
    },
})

export const Running = meta.story({
    args: {
        open: true,
        tool: {
            ...executeTool,
            status: "in_progress",
            content: [{ type: "text", text: "RUN  v3.2.4 /work/mobile\n" }],
        },
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/RUN v3.2.4/)).toBeVisible()
    },
})

export const Failed = meta.story({
    args: {
        open: true,
        tool: {
            ...executeTool,
            status: "failed",
            content: [
                {
                    type: "text",
                    text: "FAIL src/auth/LoginForm.test.tsx > submits on Enter\nAssertionError: expected 0 calls, got 1\n",
                },
            ],
        },
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/AssertionError/)).toBeVisible()
    },
})

export const Truncated = meta.story({
    args: {
        open: true,
        tool: toolCall({
            title: "Run pnpm install --force",
            kind: "execute",
            is_truncated: true,
            content: [{ type: "text", text: "Packages: +1204\nProgress: resolved 1204, reused 1190, downloaded 14\n" }],
        }),
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Output cut at 1 MiB.")).toBeVisible()
    },
})

export const NoOutput = meta.story({
    args: { tool: toolCall({ title: "Move src/auth/useLogin.ts to src/auth/login/useLogin.ts", kind: "move" }) },
    play: async ({ canvas }) => {
        await expect(canvas.getByText(/^Move src\/auth/)).toBeVisible()
        await expect(canvas.queryByRole("button")).toBeNull()
    },
})

export const LongOutput = meta.story({
    args: {
        open: true,
        tool: {
            ...executeTool,
            content: [
                {
                    type: "text",
                    text: Array.from(
                        { length: LONG_OUTPUT_LINES },
                        (_, index) => `line ${index + 1} of the output`,
                    ).join("\n"),
                },
            ],
        },
    },
    play: async ({ canvasElement }) => {
        const output = canvasElement.querySelector("pre") as HTMLElement
        await expect(output.scrollHeight).toBeGreaterThan(output.clientHeight)
    },
})

export const Dark = meta.story({
    parameters: NO_CONTRAST_CHECK,
    globals: { theme: "dark" },
    args: { open: true, tool: { ...readTool } },
})
