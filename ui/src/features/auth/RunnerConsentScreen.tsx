import { useAgentChoices } from "@/features/sessions"
import { ConsentScreen, type ConsentScreenProps } from "./ConsentScreen"

type RunnerConsentScreenProps = Omit<ConsentScreenProps, "agents" | "isLoadingAgents" | "isAgentsError">

export function RunnerConsentScreen(props: RunnerConsentScreenProps) {
    const { agents, agentsState } = useAgentChoices(props.workspace)

    return (
        <ConsentScreen
            {...props}
            agents={agents.filter((agent) => !agent.is_assistant)}
            isLoadingAgents={agentsState === "loading"}
            isAgentsError={agentsState === "error"}
        />
    )
}
