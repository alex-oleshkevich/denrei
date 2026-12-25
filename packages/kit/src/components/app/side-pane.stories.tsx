import { MessageSquare } from "lucide-react"
import { useRef, useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { SidePane, type SidePaneHandle } from "./side-pane"

const WIDE_PX = 1000
const MEDIUM_PX = 760
const PHONE_PX = 375

type SampleProps = { width: number; storageKey: string; isBare?: boolean }

function Sample({ width, storageKey, isBare }: SampleProps) {
    const pane = useRef<SidePaneHandle>(null)
    const [isSheetOpen, setSheetOpen] = useState(false)
    return (
        <div className="@container/panel flex h-96 flex-col rounded-lg border border-line-secondary" style={{ width }}>
            <SidePane
                ref={pane}
                label="Notes"
                icon={<MessageSquare />}
                storageKey={storageKey}
                isBare={isBare}
                isSheetOpen={isSheetOpen}
                onSheetOpenChange={setSheetOpen}
                pane={<p className="p-4 text-fg-secondary text-ui">The pane keeps its width and its place.</p>}
            >
                <div className="p-4 text-fg-secondary text-ui">
                    <p>The main content fills the rest.</p>
                    <Button variant="outline" className="mt-3 @4xl/panel:hidden" onClick={() => pane.current?.toggle()}>
                        Notes
                    </Button>
                </div>
            </SidePane>
        </div>
    )
}

const meta = preview.meta({
    title: "Layout/Side pane",
    tags: ["autodocs"],
    component: SidePane,
    args: {
        label: "Notes",
        icon: null,
        storageKey: "story.side-pane",
        pane: null,
        children: null,
        isSheetOpen: false,
        onSheetOpenChange: fn(),
    },
    beforeEach() {
        localStorage.removeItem("story.side-pane.collapsed")
        localStorage.setItem("story.side-pane-rail.collapsed", "1")
    },
})

export const Beside = meta.story({ render: () => <Sample width={WIDE_PX} storageKey="story.side-pane" /> })

export const Rail = meta.story({ render: () => <Sample width={WIDE_PX} storageKey="story.side-pane-rail" /> })

export const Bare = meta.story({ render: () => <Sample width={WIDE_PX} storageKey="story.side-pane" isBare /> })

export const MediumWidth = meta.story({ render: () => <Sample width={MEDIUM_PX} storageKey="story.side-pane" /> })

export const PhoneWidth = meta.story({ render: () => <Sample width={PHONE_PX} storageKey="story.side-pane" /> })
