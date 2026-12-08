import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { Button } from "../../ui/button"
import { Person } from "../people"
import { type PersonOption, PersonPicker, type PersonPickerProps } from "./PersonPicker"

const people: PersonOption[] = [
    { id: "u1", name: "Ada Lovelace", hue: "indigo", email: "ada@example.com" },
    { id: "u2", name: "Grace Hopper", hue: "indigo", email: "grace@example.com" },
    { id: "u3", name: "Maximilian Alexander Featherstonehaugh-Cholmondeley", hue: "indigo" },
]

function Stateful(args: PersonPickerProps) {
    const [value, setValue] = useState(args.value)
    const current = people.find((person) => person.id === value)
    return (
        <PersonPicker
            {...args}
            value={value}
            onChange={(next) => {
                args.onChange(next)
                setValue(next)
            }}
        >
            <Button variant="outline">
                <Person person={current} size={16} />
                {current?.name ?? "Unassigned"}
            </Button>
        </PersonPicker>
    )
}

const meta = preview.meta({
    title: "Components/Person picker",
    tags: ["autodocs"],
    component: PersonPicker,
    args: { people, value: "u1", onChange: fn(), children: <button type="button">Assignee</button> },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

export const Default = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Ada Lovelace/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Grace Hopper/ }))
        await expect(args.onChange).toHaveBeenCalledWith("u2")
        await waitFor(() =>
            expect(canvas.getByRole("button", { name: /Grace Hopper/ })).toHaveAttribute("aria-expanded", "false"),
        )
    },
})

export const Unassign = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Ada Lovelace/ }))
        await waitFor(() => expect(screen.getByRole("option", { selected: true })).toBeVisible())
        await userEvent.keyboard("0")
        await expect(args.onChange).toHaveBeenCalledWith(undefined)
    },
})

export const Reporter = meta.story({
    args: { noneLabel: null, placeholder: "Set reporter to…", hotkey: "R", open: true },
    parameters: { docs: { story: { inline: false, iframeHeight: "300px" } } },
    play: async () => {
        await waitFor(() => expect(screen.getByRole("option", { name: /Ada Lovelace/ })).toBeVisible())
        await expect(screen.queryByRole("option", { name: /No assignee/ })).toBeNull()
    },
})

export const Open = meta.story({
    args: { open: true },
    parameters: { docs: { story: { inline: false, iframeHeight: "300px" } } },
    play: async () => {
        await expect(await screen.findByRole("option", { name: /Ada Lovelace/ })).toHaveAttribute(
            "aria-selected",
            "true",
        )
    },
})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })

export const AgentsWithPresence = meta.story({
    args: {
        people: [
            { id: "a1", name: "Builder", hue: "indigo", agent: true, state: "working" },
            { id: "a2", name: "Reviewer", hue: "indigo", agent: true, state: "disconnected" },
            { id: "a3", name: "Docs", hue: "indigo", agent: true },
        ],
        value: "a1",
        open: true,
        noneLabel: "No agent",
        placeholder: "Delegate to…",
    },
    parameters: { docs: { story: { inline: false, iframeHeight: "300px" } } },
    play: async () => {
        const builder = await screen.findByRole("option", { name: /Builder/ })
        await expect(builder).toHaveTextContent("Working")
        await expect(screen.getByRole("option", { name: /Reviewer/ })).toHaveTextContent("Disconnected")
    },
})
