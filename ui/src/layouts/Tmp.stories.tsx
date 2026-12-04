import { Moon, UserRound } from "lucide-react"
import { expect, userEvent, waitFor, within } from "storybook/test"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { p95ToFrameReady, press } from "@/test/perf"
import preview from "../../.storybook/preview"
import { Sidebar } from "./Sidebar"

const gone = async () => {
    await userEvent.keyboard("{Escape}")
    await waitFor(() => expect(within(document.body).queryByRole("menu")).toBeNull())
}
const meta = preview.meta({
    parameters: { bare: true },
    render: () => (
        <div className="flex">
            <Sidebar
                workspace={{ name: "Acme", slug: "acme" }}
                workspaces={[{ name: "Acme", slug: "acme" }]}
                user={{ name: "Alex Rivera" }}
                onSignOut={() => {}}
            />
            {[true, false].map((modal) => (
                <DropdownMenu key={String(modal)} modal={modal}>
                    <DropdownMenuTrigger>{modal ? "Modal" : "Free"}</DropdownMenuTrigger>
                    <DropdownMenuContent>
                        <DropdownMenuItem>
                            <UserRound /> A
                        </DropdownMenuItem>
                        <DropdownMenuItem>
                            <Moon /> B
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            ))}
        </div>
    ),
})
export const Tmp = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const out: string[] = []
        for (const name of ["Modal", "Free", "Modal", "Free"]) {
            const btn = await canvas.findByRole("button", { name })
            out.push(name + " " + (await p95ToFrameReady({ prepare: gone, run: () => press(btn) })).toFixed(1))
        }
        await expect(out.join(", ")).toBe("x")
    },
})
