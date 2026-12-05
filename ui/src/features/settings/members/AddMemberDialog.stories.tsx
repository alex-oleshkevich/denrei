import { expect, fn, waitFor, within } from "storybook/test"
import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@/test/perf"
import preview from "../../../../.storybook/preview"
import { AddMemberDialog, type MemberCandidate } from "./AddMemberDialog"

const onAdd = fn()

const candidates: MemberCandidate[] = [
    {
        user_id: "01900000-0000-7000-8000-0000000000b1",
        name: "Avery Chen",
        email: "avery.chen@example.com",
        hue: "indigo",
    },
    {
        user_id: "01900000-0000-7000-8000-0000000000b2",
        name: "Grace Hopper",
        email: "grace@example.com",
        hue: "indigo",
    },
    {
        user_id: "01900000-0000-7000-8000-0000000000b3",
        name: "Linus Berg",
        email: "linus.berg@example.com",
        hue: "indigo",
    },
]

const longCandidate: MemberCandidate = {
    user_id: "01900000-0000-7000-8000-0000000000b4",
    name: "Alexandria Montgomery-Featherstonehaugh-Wellington",
    email: "alexandria.montgomery-featherstonehaugh@platform-reliability.example.com",
    hue: "indigo",
}

const meta = preview.meta({
    title: "Blocks/Members/Add member dialog",
    component: AddMemberDialog,
    args: { open: true, onOpenChange: fn(), candidates, onAdd },
})

export const Default = meta.story({
    play: async () => {
        await expect(await within(document.body).findByRole("dialog")).toBeVisible()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const Empty = meta.story({ args: { candidates: [] } })

export const Loading = meta.story({ args: { isLoading: true } })

export const ErrorState = meta.story({ args: { error: "Could not load people. Try again." } })

export const LongContent = meta.story({ args: { candidates: [longCandidate, ...candidates] } })

export const SearchNarrows = meta.story({
    play: async ({ userEvent }) => {
        const dialog = await within(document.body).findByRole("dialog")
        await userEvent.type(within(dialog).getByRole("combobox", { name: "Search people" }), "grace")
        await waitFor(() => expect(within(dialog).getAllByRole("option")).toHaveLength(1))
    },
})

export const AddsSelected = meta.story({
    play: async ({ userEvent }) => {
        const dialog = await within(document.body).findByRole("dialog")
        const submit = within(dialog).getByRole("button", { name: "Add member" })
        await expect(submit).toBeDisabled()
        await userEvent.click(within(dialog).getByRole("option", { name: /Grace Hopper/ }))
        await userEvent.click(submit)
        await expect(onAdd).toHaveBeenCalledWith(candidates[1]?.user_id)
    },
})

export const AddsByKeyboard = meta.story({
    play: async ({ userEvent }) => {
        onAdd.mockClear()
        const dialog = await within(document.body).findByRole("dialog")
        const search = within(dialog).getByRole("combobox", { name: "Search people" })
        await userEvent.type(search, "li")
        await waitFor(() => expect(within(dialog).getAllByRole("option")).toHaveLength(1))
        await userEvent.keyboard("{ArrowDown}{Enter}")
        await expect(onAdd).toHaveBeenCalledWith(candidates[2]?.user_id)
    },
})

export const PerfSelect = meta.story({
    tags: ["perf", "!dev"],
    play: async () => {
        const dialog = await within(document.body).findByRole("dialog")
        const options = within(dialog).getAllByRole("option")
        let next = 0
        const p95 = await p95ToFrameReady({
            run: () => press(options[next++ % options.length] as Element),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
