import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PlanToolbar } from "./PlanToolbar"
import { PlanReferencesButton } from "./references/PlanReferencesButton"

const meta = preview.meta({
    title: "Blocks/Plans/Plan toolbar",
    component: PlanToolbar,
    args: {
        tab: "board",
        onTabChange: fn(),
        controlsRef: () => undefined,
        references: <PlanReferencesButton workspace="acme" planId="plan-offline" />,
        isZen: false,
        onZenChange: fn(),
        onToggleChat: fn(),
    },
    parameters: { layout: "fullscreen" },
})

export const Default = meta.story({})

export const Zen = meta.story({ args: { isZen: true } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
