import { useState } from "react"
import { fn } from "storybook/test"
import { KeyboardHost } from "@/test/keyboard-host"
import { ScreenAt } from "@/test/screen-story"
import preview from "../../../../../.storybook/preview"
import { bannerMockup, dispatcherMockup, htmlMockup, queueMockup } from "../../design/mockups/mockups-sample"
import { sampleBoard } from "../board-sample"
import { linksFrom } from "./play-links"
import { ScreenPlay, type ScreenPlayProps } from "./ScreenPlay"

const linksOfSample = (mockup_id: string) => linksFrom(sampleBoard, mockup_id)
const noLinks = () => []
const linkToQueue = () => [{ arrow_id: "arrow", to_id: queueMockup.mockup_id, text: "" }]

function Playing(props: ScreenPlayProps) {
    const [theme, setTheme] = useState(props.theme)
    return (
        <ScreenAt path="/acme/plans/plan-1">
            <KeyboardHost />
            <ScreenPlay {...props} theme={theme} onThemeToggle={() => setTheme(theme === "dark" ? "light" : "dark")} />
        </ScreenAt>
    )
}

const meta = preview.meta({
    title: "Blocks/Plans/ScreenPlay",
    component: Playing,
    args: {
        screens: [bannerMockup, queueMockup, dispatcherMockup],
        components: [],
        startId: bannerMockup.mockup_id,
        linksFrom: linksOfSample,
        theme: "light",
        onThemeToggle: fn(),
        onClose: fn(),
    },
    parameters: { layout: "fullscreen" },
})

/** A click beside the blue part shows what can be clicked. */
export const Phone = meta.story({})

export const Desktop = meta.story({ args: { startId: dispatcherMockup.mockup_id } })

/** The arrow keys ask which way to go. */
export const TwoWays = meta.story({ args: { startId: queueMockup.mockup_id } })

export const NothingOpens = meta.story({ args: { linksFrom: noLinks, screens: [dispatcherMockup] } })

/** Its parts are not known, so only arrows lead on. */
export const Html = meta.story({
    args: { screens: [htmlMockup, queueMockup], startId: htmlMockup.mockup_id, linksFrom: linkToQueue },
})

export const Dark = meta.story({ args: { theme: "dark" }, globals: { theme: "dark" } })

export const OnAPhone = meta.story({ globals: { viewport: { value: "mobile1" } } })
