import { expect, waitFor } from "storybook/test"
import preview from "../.storybook/preview"
import { MermaidDiagram } from "./MermaidDiagram"

const MERMAID_LOAD_MS = 10_000
const FLOWCHART =
    "flowchart LR\n    A[Open checkout] --> B{Saved card?}\n    B -->|yes| C[Retry once]\n    B -->|no| D[Ask for card]"
const SEQUENCE =
    "sequenceDiagram\n    Client->>API: Pay\n    API->>Bank: Charge\n    Bank-->>API: Needs 3DS\n    API-->>Client: Retry"
const HOSTILE = `flowchart LR
    A["<img src=x onerror=alert(1)>"] --> B["<script>alert(1)</script>"]
    click A href "javascript:alert(1)"
    click B href "javascript:alert(2)"`

const meta = preview.meta({
    title: "Components/Mermaid diagram",
    tags: ["autodocs"],
    component: MermaidDiagram,
    args: { source: FLOWCHART },
    decorators: [
        (Story) => (
            <div className="max-w-xl">
                <Story />
            </div>
        ),
    ],
})

export const Flowchart = meta.story({
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("img", { name: "Diagram" }).querySelector("svg")).toBeTruthy(), {
            timeout: MERMAID_LOAD_MS,
        })
    },
})

export const Sequence = meta.story({ args: { source: SEQUENCE } })

export const BadDiagram = meta.story({
    args: { source: "flowchart LR\n    A --> --> B" },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("alert", {}, { timeout: MERMAID_LOAD_MS })).toBeVisible()
        await expect(canvas.getByText(/A --> --> B/)).toBeVisible()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const HostileLabels = meta.story({
    args: { source: HOSTILE },
    play: async ({ canvas }) => {
        const diagram = await canvas.findByRole("img", { name: "Diagram" }, { timeout: MERMAID_LOAD_MS })
        const markup = diagram.innerHTML
        await expect(diagram.querySelector("script")).toBeNull()
        await expect(markup).not.toMatch(/\son\w+\s*=/i)
        await expect(markup).not.toMatch(/javascript:/i)
    },
})
