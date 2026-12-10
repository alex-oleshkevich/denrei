import type { PersonData } from "@denrei/kit/components/app/people"
import { agentLogo } from "./agent-logos"

export function agentPerson(name: string): PersonData {
    const lower = name.toLowerCase()
    const hue = lower.includes("claude") ? "orange" : lower.includes("codex") ? "green" : "indigo"
    return { name, hue, agent: true, icon: agentLogo(name) }
}
