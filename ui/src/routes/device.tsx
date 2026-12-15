import { createFileRoute } from "@tanstack/react-router"
import { useState } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { homeRedirect, requireUser } from "@/auth/guards"
import {
    type ConsentDecision,
    ConsentScreen,
    DeviceCodeScreen,
    DeviceDoneScreen,
    RunnerConsentScreen,
} from "@/features/auth"
import { useWorkspaceProjects } from "@/features/projects"
import { api } from "@/lib/api"

type DeviceRequest = { name: string; runner: boolean; created_at: string }

type Step =
    | { name: "code" }
    | { name: "consent"; userCode: string; client: DeviceRequest }
    | { name: "done"; allowed: boolean }

const MINUTE_MS = 60_000
function requestedAgo(createdAt: string): string {
    const minutes = Math.floor((Date.now() - Date.parse(createdAt)) / MINUTE_MS)
    return `Requested ${new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(-minutes, "minute")}`
}

export const Route = createFileRoute("/device")({
    staticData: { title: "Device" },
    beforeLoad: async ({ context, location }) => {
        const user = await requireUser(context, location.href)
        if (user.workspaces.length === 0) throw homeRedirect(user)
        return { user }
    },
    component: DeviceRoute,
})

function DeviceRoute() {
    const { user } = Route.useRouteContext()
    const { getToken } = useAuthAdapter()
    const [step, setStep] = useState<Step>({ name: "code" })
    const [workspace, setWorkspace] = useState(user.workspaces[0]?.slug ?? "")
    const projects = useWorkspaceProjects(workspace)

    if (step.name === "done") return <DeviceDoneScreen allowed={step.allowed} />

    if (step.name === "consent") {
        const { userCode, client } = step
        const decide = async (decision: ConsentDecision) => {
            await api("POST", "/api/oauth/device", { user_code: userCode, ...decision }, getToken)
            setStep({ name: "done", allowed: decision.allow })
        }

        const Screen = client.runner ? RunnerConsentScreen : ConsentScreen

        return (
            <Screen
                clientName={client.name}
                notice={
                    <>
                        Only allow this if you just ran{" "}
                        <code>{client.runner ? "denrei-runner login" : "denrei login"}</code> yourself.{" "}
                        {requestedAgo(client.created_at)}.
                    </>
                }
                canWrite
                workspaces={user.workspaces}
                workspace={workspace}
                onWorkspaceChange={setWorkspace}
                projects={projects.projects}
                isLoadingProjects={projects.isLoading}
                isProjectsError={Boolean(projects.error)}
                onDecide={decide}
            />
        )
    }

    const lookUp = async (userCode: string) => {
        const client = await api<DeviceRequest>("POST", "/api/oauth/device/lookup", { user_code: userCode }, getToken)
        setStep({ name: "consent", userCode, client })
    }

    return <DeviceCodeScreen onSubmit={lookUp} />
}
