import { expect, userEvent, waitFor, within } from "storybook/test"
import { HOSTILE_BODIES } from "./sample-data"

const OPEN_BUDGET_MS = 300

export async function expectHostileBodiesOpenReadOnly(canvasElement: HTMLElement, onEdit: unknown) {
    const canvas = within(canvasElement)
    await import("../editor-impl")

    const started = performance.now()
    await userEvent.click(canvas.getByRole("button", { name: "Open bodies" }))
    await waitFor(() => expect(canvasElement.querySelectorAll(".ProseMirror")).toHaveLength(3))
    await expect(performance.now() - started).toBeLessThan(OPEN_BUDGET_MS)

    for (const [name, body] of Object.entries(HOSTILE_BODIES)) {
        const editor = canvas.getByRole("textbox", { name })
        await expect(editor).toHaveTextContent(body.trim())
        await expect(editor).toHaveAttribute("contenteditable", "false")
        await userEvent.click(editor)
        await userEvent.keyboard("x")
        await userEvent.tab()
    }
    await expect(onEdit).not.toHaveBeenCalled()
}
