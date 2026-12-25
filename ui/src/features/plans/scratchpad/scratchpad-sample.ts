import { samplePlan } from "../plans-sample"
import { SAMPLE_PICTURE_ID } from "../references/references-sample"
import { SCRATCHPAD_MAX_LENGTH } from "./scratchpad-data"

const ALMOST_FULL_GAP = 2000

export const sampleScratchpad = `## Ideas

- Let the courier retry a stuck delivery by hand
- Show how old the saved route is, not only that the phone is offline
- Ask the depot what happens to a stop that two people change

## From the ride along

The basement of the north depot has **no signal at all**. Couriers scan there, then walk up a ramp and expect everything to be sent.

![dead-zones-berlin.png](file:${SAMPLE_PICTURE_ID})

> “I write the number on my hand when the app hangs.”

1. Scan the parcels
2. Drive
3. Sign, take a photo, leave`

const PARAGRAPH = "Notes about couriers, depots, parcels and phones without a signal. "

export const almostFullScratchpad = `${PARAGRAPH.repeat(6)}\n\n`
    .repeat(SCRATCHPAD_MAX_LENGTH / PARAGRAPH.length)
    .slice(0, SCRATCHPAD_MAX_LENGTH - ALMOST_FULL_GAP)

export const longWordScratchpad = `# ${"Everything we heard about deliveries without a signal ".repeat(4)}\n\n${"https://depot.example.com/".padEnd(260, "deliveries")}`

/** What each plan starts with in the mock server. */
export const scratchpadByPlan: Record<string, string> = { [samplePlan.plan_id]: sampleScratchpad }
