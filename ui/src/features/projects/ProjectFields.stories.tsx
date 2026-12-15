import { useApiForm } from "@denrei/kit/components/app/form"
import { expect, fn, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ProjectFields, type ProjectFieldsProps } from "./ProjectFields"
import type { ProjectInput } from "./projects-data"

type ProjectFieldsDemoProps = Omit<ProjectFieldsProps, "form"> & { defaultValues: ProjectInput }

function ProjectFieldsDemo({ defaultValues, ...props }: ProjectFieldsDemoProps) {
    const form = useApiForm<ProjectInput>({ defaultValues, submit: fn(async () => undefined) })
    return (
        <form.AppForm>
            <form.Form>
                <ProjectFields form={form} {...props} />
            </form.Form>
        </form.AppForm>
    )
}

const meta = preview.meta({
    component: ProjectFieldsDemo,
    title: "Blocks/Projects/Fields",
    args: {
        defaultValues: { name: "", key: "", hue: "indigo" },
        keyHint: "Prefix of issue keys, such as PAY-123.",
        deriveKeyFromName: true,
    },
    decorators: [
        (Story) => (
            <div className="mx-auto w-full max-w-[520px] p-4">
                <Story />
            </div>
        ),
    ],
})

export const Empty = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(await canvas.findByLabelText("Name"), "Mobile app")
        await expect(canvas.getByLabelText("Key")).toHaveValue("MA")
    },
})

export const Filled = meta.story({
    args: {
        defaultValues: { name: "Payments", key: "PAY", hue: "teal" },
        keyHint: "Changing the key breaks old links to this project.",
        deriveKeyFromName: false,
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByLabelText("Key")).toHaveValue("PAY")
    },
})

export const InvalidKey = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(await canvas.findByLabelText("Key"), "p")
        await userEvent.tab()
        await waitFor(() => expect(canvas.getByText("2–5 letters or digits, starting with a letter")).toBeVisible())
    },
})
