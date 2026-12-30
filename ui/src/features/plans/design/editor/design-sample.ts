import { samplePlan } from "../../plans-sample"
import type { Mockup } from "../design-types"
import { type PartNode, partsOf } from "../mockups/mockup-templates"
import { actionComponent, sampleMockup } from "../mockups/mockups-sample"
import { ownType } from "../own-components"

const MANY_SCREENS = 12
/** With the bar, its button and the list this makes 60 parts. */
const SECTIONS = 8
const LONG_WORD = "Donaudampfschifffahrtsgesellschaftskapitänsmütze"

const section = (index: number): PartNode => ({
    id: `section-${index}`,
    type: "Card",
    props: { title: `Stop ${index + 1}`, description: "Before 10:30" },
    children: [
        {
            id: `line-${index}`,
            type: "Stack",
            props: { direction: "row", align: "center" },
            children: [
                { id: `icon-${index}`, type: "Icon", props: { name: "map-pin" } },
                { id: `text-${index}`, type: "Text", props: { text: "12 Harbor Street" } },
            ],
        },
        { id: `state-${index}`, type: "Pill", props: { text: "Waiting" } },
        { id: `done-${index}`, type: "Button", slot: "footer", props: { text: "Delivered", size: "sm" } },
        { id: `skip-${index}`, type: "Button", slot: "footer", props: { text: "Skip", size: "sm", variant: "ghost" } },
    ],
})

const largeScreen: PartNode[] = [
    {
        id: "bar",
        type: "AppBar",
        props: { title: "Stops" },
        children: [{ id: "menu", type: "IconButton", slot: "actions", props: { icon: "more", label: "More" } }],
    },
    {
        id: "body",
        type: "Stack",
        props: { padding: "4", gap: "4" },
        children: [{ id: "intro", type: "Text" }, ...Array.from({ length: SECTIONS }, (_, index) => section(index))],
    },
]

/** Twelve screens of sixty parts, for the speed of the canvas. */
export const largeDesign: Mockup[] = Array.from({ length: MANY_SCREENS }, (_, index) =>
    sampleMockup(`mockup-large-${index}`, {
        key: `MCK-${100 + index}`,
        name: `Stops of shift ${index + 1}`,
        content: { parts: partsOf(largeScreen), html: null },
    }),
)

export const goneComponents: Mockup[] = [
    sampleMockup("mockup-gone", {
        key: "MCK-9",
        name: "Parts that are gone",
        content: {
            html: null,
            parts: partsOf([
                { id: "bar", type: "AppBar", props: { title: "Deliveries" } },
                {
                    id: "body",
                    type: "Stack",
                    props: { padding: "4", gap: "3" },
                    children: [
                        { id: "carousel", type: "PhotoCarousel", props: { photos: ["front", "back"] } },
                        { id: "deleted", type: ownType("mockup-deleted") },
                        { id: "button", type: "Button", props: { text: "Send", variant: "sparkling" } },
                    ],
                },
            ]),
        },
    }),
]

export const longTexts: Mockup[] = [
    sampleMockup("mockup-long", {
        key: "MCK-10",
        name: `${samplePlan.title}, with a name that is much longer than the screen it belongs to`,
        content: {
            html: null,
            parts: partsOf([
                { id: "bar", type: "AppBar", props: { title: `Deliveries of ${LONG_WORD}` } },
                {
                    id: "body",
                    type: "Stack",
                    props: { padding: "4", gap: "3" },
                    children: [
                        { id: "title", type: "Heading", props: { text: `${LONG_WORD} ${LONG_WORD}` } },
                        {
                            id: "row",
                            type: "Row",
                            props: { title: `${LONG_WORD} on the second floor of the back house` },
                        },
                        { id: "button", type: "Button", props: { text: `Send ${LONG_WORD} to everybody who waits` } },
                    ],
                },
            ]),
        },
    }),
    { ...actionComponent, name: `Queued action of ${LONG_WORD}` },
]
