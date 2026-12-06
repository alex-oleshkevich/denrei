import { useApiForm } from "@denrei/kit/components/app/form"
import { SettingsBox, SettingsGroup, SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { ProjectFields } from "./ProjectFields"
import type { ProjectData, ProjectInput } from "./projects-data"

export type ProjectGeneralSettingsProps = {
    project: ProjectData
    onSave: (change: ProjectInput) => Promise<unknown>
}

export function ProjectGeneralSettings({ project, onSave }: ProjectGeneralSettingsProps) {
    const form = useApiForm<ProjectInput>({
        defaultValues: { name: project.name, key: project.key, hue: project.hue },
        submit: onSave,
    })

    return (
        <>
            <SettingsTitle title={project.name} />
            <SettingsGroup title="General">
                <SettingsBox className="px-4 py-4">
                    <form.AppForm>
                        <form.Form>
                            <ProjectFields form={form} keyHint="Changing the key breaks old links to this project." />
                            <form.SubmitButton>Save</form.SubmitButton>
                        </form.Form>
                    </form.AppForm>
                </SettingsBox>
            </SettingsGroup>
        </>
    )
}
