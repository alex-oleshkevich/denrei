import { ThemeProvider, useTheme } from "@denrei/kit/theme"
import { QueryClientProvider } from "@tanstack/react-query"
import { createHashHistory, RouterProvider } from "@tanstack/react-router"
import { Moon, Sun } from "lucide-react"
import { useState } from "react"
import { createRoot } from "react-dom/client"
import { queryClient } from "@/lib/query-client"
import { router } from "@/router"
import { installFixtures } from "./fixtures"
import "./controls.css"
import "./relay.css"
import "./relations.css"

const detail = "/acme/issue/MOB-12"
const list = "/acme/projects/MOB/issues?tab=all"
installFixtures()
if (!location.hash) location.hash = detail
router.update({ history: createHashHistory() })

function PreviewControls() {
    const { resolvedTheme, setTheme } = useTheme()
    const [look, setLook] = useState("relay")
    const dark = resolvedTheme === "dark"
    function change(next: string) {
        document.documentElement.dataset.look = next
        setLook(next)
    }
    return (
        <nav id="compare" aria-label="Preview controls">
            <button type="button" aria-pressed={look === "current"} onClick={() => change("current")}>
                Current
            </button>
            <button type="button" aria-pressed={look === "relay"} onClick={() => change("relay")}>
                Relay
            </button>
            <a href={`#${list}`}>List</a>
            <a href={`#${detail}`}>Full issue</a>
            <button type="button" aria-label="Switch theme" onClick={() => setTheme(dark ? "light" : "dark")}>
                {dark ? <Sun size={15} /> : <Moon size={15} />}
            </button>
        </nav>
    )
}

const root = document.getElementById("root")
if (!root) throw new Error("Missing preview root")
createRoot(root).render(
    <ThemeProvider defaultTheme="dark">
        <QueryClientProvider client={queryClient}>
            <RouterProvider router={router} />
        </QueryClientProvider>
        <PreviewControls />
    </ThemeProvider>,
)
