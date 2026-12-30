import { PickerList, type PickerOption, PickerPopover } from "@denrei/kit/components/app/pickers"
import { SettingsBox, SettingsGroup, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { Plus, TriangleAlert } from "lucide-react"
import type { ReactElement } from "react"
import type { ProjectData, ProjectRepository } from "@/features/projects"

const SEARCH_MAX_LENGTH = 100

export type AvailableRepository = {
    code_host_id: string
    host_repository_id: number
    path: string
    project_id: string | null
}

export type RepositoryPicking = "add" | "remove"

export type RepositoriesSectionProps = {
    project_id: string
    repositories: readonly ProjectRepository[]
    projects: readonly Pick<ProjectData, "project_id" | "key">[]
    canManage: boolean
    isConnected: boolean | undefined
    settingsLink: ReactElement
    available?: readonly AvailableRepository[]
    hasLoadError?: boolean
    onRetry: () => void
    picking?: RepositoryPicking
    onPickingChange: (picking: RepositoryPicking | undefined) => void
    onAdd: (link: Pick<AvailableRepository, "code_host_id" | "host_repository_id">) => void
    onRemove: (repository_id: string) => void
}

const optionValue = (repository: AvailableRepository) => `${repository.code_host_id}:${repository.host_repository_id}`

export function RepositoriesSection({
    project_id,
    repositories,
    projects,
    canManage,
    isConnected,
    settingsLink,
    available,
    hasLoadError = false,
    onRetry,
    picking,
    onPickingChange,
    onAdd,
    onRemove,
}: RepositoriesSectionProps) {
    // By path, not project: a list loaded before the last add or remove is still right.
    const offered = available?.filter((candidate) => !repositories.some((row) => row.path === candidate.path)) ?? []
    const addOptions: PickerOption[] = offered.map((repository) => {
        const holder =
            repository.project_id === project_id
                ? undefined
                : projects.find((project) => project.project_id === repository.project_id)
        return {
            value: optionValue(repository),
            label: repository.path,
            meta: holder?.key,
            disabled: holder !== undefined,
        }
    })
    const needsGithub = canManage && isConnected === false

    return (
        <SettingsGroup
            title="Repositories"
            actions={
                canManage &&
                isConnected && (
                    <PickerPopover
                        open={picking === "add"}
                        onOpenChange={(open) => onPickingChange(open ? "add" : undefined)}
                        align="end"
                        title="Add repository"
                        className="w-[360px]"
                        trigger={
                            <Button variant="outline">
                                <Plus />
                                Add repository
                            </Button>
                        }
                    >
                        {hasLoadError ? (
                            <div role="alert" className="flex flex-col items-center gap-3 p-6 text-center text-ui">
                                <p className="flex items-center gap-1.5 text-error">
                                    <TriangleAlert aria-hidden className="size-4 shrink-0" />
                                    GitHub does not answer.
                                </p>
                                <Button variant="outline" onClick={onRetry}>
                                    Retry
                                </Button>
                            </div>
                        ) : (
                            <PickerList
                                options={addOptions}
                                isSelected={() => false}
                                onSelect={(value) => {
                                    const repository = offered.find((candidate) => optionValue(candidate) === value)
                                    if (!repository) return

                                    const { code_host_id, host_repository_id } = repository
                                    onPickingChange(undefined)
                                    onAdd({ code_host_id, host_repository_id })
                                }}
                                placeholder="Add a repository…"
                                emptyText={available ? "No repositories found" : "Loading…"}
                                maxLength={SEARCH_MAX_LENGTH}
                            />
                        )}
                    </PickerPopover>
                )
            }
        >
            <SettingsBox>
                {repositories.map((repository) => (
                    <SettingsRow
                        key={repository.repository_id}
                        columns
                        title={
                            <span className="block truncate" title={repository.path}>
                                {repository.path}
                            </span>
                        }
                        control={
                            canManage && (
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    aria-label={`Remove ${repository.path}`}
                                    onClick={() => onRemove(repository.repository_id)}
                                >
                                    Remove
                                </Button>
                            )
                        }
                    />
                ))}
                {needsGithub && <SettingsRow title="GitHub is not connected" render={settingsLink} />}
                {!needsGithub && repositories.length === 0 && (
                    <SettingsRow title={<span className="font-normal text-fg-tertiary">No repositories</span>} />
                )}
            </SettingsBox>
            {canManage && (
                <PickerPopover
                    open={picking === "remove"}
                    onOpenChange={(open) => onPickingChange(open ? "remove" : undefined)}
                    title="Remove repository"
                    trigger={<button type="button" hidden aria-label="Remove repository" />}
                >
                    <PickerList
                        options={repositories.map((row) => ({ value: row.repository_id, label: row.path }))}
                        isSelected={() => false}
                        onSelect={(repository_id) => {
                            onPickingChange(undefined)
                            onRemove(repository_id)
                        }}
                        placeholder="Remove a repository…"
                        maxLength={SEARCH_MAX_LENGTH}
                    />
                </PickerPopover>
            )}
        </SettingsGroup>
    )
}
