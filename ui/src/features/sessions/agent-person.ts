import { hueFor } from "@denrei/kit/components/app/initial-mark"
import type { PersonData } from "@denrei/kit/components/app/people"
import { agentLogo } from "./agent-logos"

export function agentPerson(user_id: string, name: string): PersonData {
    return { name, hue: hueFor(user_id), agent: true, icon: agentLogo(name) }
}
