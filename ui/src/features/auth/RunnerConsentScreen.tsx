import { useWorkspaceMembers, workspaceAgents } from "@/features/settings"
import { ConsentScreen, type ConsentScreenProps } from "./ConsentScreen"

type RunnerConsentScreenProps = Omit<ConsentScreenProps, "agents" | "isLoadingAgents" | "isAgentsError">

export function RunnerConsentScreen(props: RunnerConsentScreenProps) {
    const { members, isLoading, error } = useWorkspaceMembers(props.workspace)

    return (
        <ConsentScreen
            {...props}
            agents={workspaceAgents(members)}
            isLoadingAgents={isLoading}
            isAgentsError={Boolean(error)}
        />
    )
}
