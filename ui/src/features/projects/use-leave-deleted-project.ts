import { useMatch, useNavigate, useParams } from "@tanstack/react-router"
import { useEffect, useRef } from "react"
import type { ProjectData } from "./projects-data"

export function useRouteProjectKey() {
    const { key } = useParams({ strict: false })
    const isIssueRoute = useMatch({ from: "/$workspace/issue/$key", shouldThrow: false }) !== undefined
    if (!key) return undefined
    return (isIssueRoute ? key.slice(0, key.lastIndexOf("-")) : key).toUpperCase()
}

export function useLeaveDeletedProject(workspace: string, projects: readonly ProjectData[]) {
    const navigate = useNavigate()
    const { key } = useParams({ strict: false })
    const projectKey = useRouteProjectKey()
    const openProjectId = useRef<string>(undefined)

    useEffect(() => {
        if (!key || !projectKey) {
            openProjectId.current = undefined
            return
        }
        const open = projects.find((project) => project.key === projectKey)
        if (open) {
            openProjectId.current = open.project_id
            return
        }
        const renamed = projects.find((project) => project.project_id === openProjectId.current)
        if (renamed) {
            const issueSuffix = key.slice(key.lastIndexOf("-"))
            const nextKey = key.toUpperCase() === projectKey ? renamed.key : `${renamed.key}${issueSuffix}`
            void navigate({ to: ".", params: (previous) => ({ ...previous, key: nextKey }), replace: true })
        } else if (openProjectId.current) {
            openProjectId.current = undefined
            void navigate({ to: "/$workspace/", params: { workspace } })
        }
    }, [key, projectKey, projects, workspace, navigate])
}
