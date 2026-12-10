import { CheckIcon, CircleAlertIcon, CircleDashedIcon, LoaderCircleIcon, PencilIcon, SearchIcon } from "lucide-react"
import { expect, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import {
    Trace,
    TraceCollapsible,
    TraceCollapsibleContent,
    TraceCollapsibleTrigger,
    TraceDescription,
    TraceIcon,
    TraceLine,
    TraceTitle,
} from "./trace"

const meta = preview.meta({ component: Trace, title: "Primitives/Trace", tags: ["autodocs"] })

export const Steps = meta.story({
    render: () => (
        <Trace className="max-w-md">
            <TraceLine>
                <TraceIcon>
                    <SearchIcon />
                </TraceIcon>
                <TraceTitle>Searched for "ProgressRing"</TraceTitle>
                <TraceDescription className="text-muted-foreground">4 matches</TraceDescription>
            </TraceLine>
            <TraceLine>
                <TraceIcon>
                    <PencilIcon />
                </TraceIcon>
                <TraceTitle>Edited packages/kit/src/components/ui/trace.tsx</TraceTitle>
                <TraceDescription className="text-muted-foreground">+12 −3</TraceDescription>
            </TraceLine>
            <TraceLine>
                <TraceIcon>
                    <CheckIcon />
                </TraceIcon>
                <TraceTitle>Ran pnpm --dir packages/kit test</TraceTitle>
                <TraceDescription className="text-muted-foreground">passed</TraceDescription>
            </TraceLine>
        </Trace>
    ),
})

export const Running = meta.story({
    render: () => (
        <Trace className="max-w-md">
            <TraceLine status="running">
                <TraceIcon>
                    <LoaderCircleIcon className="animate-spin" />
                </TraceIcon>
                <TraceTitle>Running just verify</TraceTitle>
            </TraceLine>
        </Trace>
    ),
})

export const Failed = meta.story({
    render: () => (
        <Trace className="max-w-md">
            <TraceLine status="error">
                <TraceIcon>
                    <CircleAlertIcon />
                </TraceIcon>
                <TraceTitle>Ran pnpm --dir packages/kit lint</TraceTitle>
                <TraceDescription className="text-muted-foreground">exit 1</TraceDescription>
            </TraceLine>
        </Trace>
    ),
})

export const Pending = meta.story({
    render: () => (
        <Trace className="max-w-md">
            <TraceLine status="pending" className="data-[status=pending]:opacity-100">
                <TraceIcon>
                    <CircleDashedIcon />
                </TraceIcon>
                <TraceTitle>Ran just test-ui</TraceTitle>
            </TraceLine>
        </Trace>
    ),
})

export const Collapsible = meta.story({
    render: () => (
        <Trace className="max-w-md">
            <TraceCollapsible>
                <TraceCollapsibleTrigger>
                    <TraceTitle>Ran just test-ui</TraceTitle>
                    <TraceDescription className="text-muted-foreground">12 tests</TraceDescription>
                </TraceCollapsibleTrigger>
                <TraceCollapsibleContent>
                    <p>stories-coverage.test.ts: 1 file, 0 failures</p>
                </TraceCollapsibleContent>
            </TraceCollapsible>
        </Trace>
    ),
    play: async ({ canvas, userEvent }) => {
        const trigger = canvas.getByRole("button", { name: /Ran just test-ui/ })
        await expect(trigger).toHaveAttribute("aria-expanded", "false")
        await userEvent.click(trigger)
        await waitFor(() => expect(canvas.getByText(/stories-coverage.test.ts/)).toBeVisible())
    },
})
