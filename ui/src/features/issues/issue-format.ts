import type { ProjectData } from "@/features/projects"
import type { IssueData } from "./issues-data"

export const issueKey = (project: Pick<ProjectData, "key">, issue: Pick<IssueData, "number">) =>
    `${project.key}-${issue.number}`

export const issueErrorMessage = (failure: unknown, fallback = "Could not save the change") =>
    failure instanceof Error ? failure.message : fallback
