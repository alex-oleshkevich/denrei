import { useEffect } from "react"
import { closeOverlay, useOverlayRequest } from "@/commands"
import type { ProjectData } from "@/features/projects"
import { useMockupActions, useOpenMockup } from "./mockups-data"
import { NewMockupDialog } from "./NewMockupDialog"

export type CreateMockupHostProps = { workspace: string; projects: readonly ProjectData[] }

export function CreateMockupHost({ workspace, projects }: CreateMockupHostProps) {
    const { name, seq } = useOverlayRequest()
    const openMockup = useOpenMockup(workspace)
    const { create } = useMockupActions(workspace)
    useEffect(() => closeOverlay, [])
    if (name !== "createMockup") return null

    return (
        <NewMockupDialog
            key={seq}
            projects={projects}
            onCreate={create}
            onCreated={openMockup}
            onClose={closeOverlay}
        />
    )
}
