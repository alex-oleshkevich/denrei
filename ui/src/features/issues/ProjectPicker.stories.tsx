import { Chip } from "@denrei/kit/components/app/pills"
import { expect, fn, screen, waitFor } from "storybook/test"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ProjectPicker } from "./ProjectPicker"

const meta = preview.meta({
    title: "Blocks/Issues/Project picker",
    component: ProjectPicker,
    args: {
        projects: sampleProjects,
        value: sampleProjects[1]?.project_id ?? "",
        onChange: fn(),
        children: <Chip label="Mobile app" />,
    },
})

export const Closed = meta.story()

export const Open = meta.story({
    args: { open: true },
    play: async () => {
        await waitFor(async () => expect(await screen.findByRole("option", { name: "Payments" })).toBeVisible())
    },
})

export const PicksAProject = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Mobile app" }))
        await userEvent.click(await screen.findByRole("option", { name: "Payments" }))
        await expect(args.onChange).toHaveBeenCalledWith(sampleProjects[2]?.project_id)
    },
})
