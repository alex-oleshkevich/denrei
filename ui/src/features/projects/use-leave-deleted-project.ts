import { useNavigate, useParams } from "@tanstack/react-router"
import { useEffect, useRef } from "react"
import type { ProjectData } from "./projects-data"

export function useLeaveDeletedProject(workspace: string, projects: readonly ProjectData[]) {
    const navigate = useNavigate()
    const { key } = useParams({ strict: false })
    const openProjectId = useRef<string>(undefined)

    useEffect(() => {
        if (!key) {
            openProjectId.current = undefined
            return
        }
        const open = projects.find((project) => project.key === key)
        if (open) {
            openProjectId.current = open.project_id
        } else if (openProjectId.current && !projects.some((project) => project.project_id === openProjectId.current)) {
            openProjectId.current = undefined
            void navigate({ to: "/$workspace", params: { workspace } })
        }
    }, [key, projects, workspace, navigate])
}
