import type { ReferenceData } from "@/features/issues"
import { sampleUser } from "@/test/sample-data"

export const SAMPLE_PICTURE_ID = "01a2b7e0-4c1d-7a52-9d1e-3f6a8b2c5d01"
const LONG_NAME_LENGTH = 160
const LONG_SUMMARY_REPEATS = 5

const reference = (reference_id: string, fields: Partial<ReferenceData>): ReferenceData => ({
    reference_id,
    file_id: null,
    url: null,
    name: "",
    kind: "link",
    summary: "",
    added_by: sampleUser.user_id,
    ...fields,
})

export const sampleReferences: ReferenceData[] = [
    reference("ref-map", {
        file_id: SAMPLE_PICTURE_ID,
        name: "dead-zones-berlin.png",
        kind: "image",
        summary: "Where couriers lost the signal in November",
    }),
    reference("ref-android", {
        url: "https://developer.android.com/develop/background-work",
        name: "Background work, Android developers",
    }),
    reference("ref-interviews", {
        file_id: "file-interviews",
        name: "courier-interviews.pdf",
        kind: "pdf",
        summary: "Six interviews, the offline part starts on page 4",
    }),
    reference("ref-api", {
        url: "https://docs.example.com/depot-api",
        name: "Depot API",
        summary: "How the app sends a delivery",
        is_inherited: true,
    }),
]

export const longReferences: ReferenceData[] = [
    reference("ref-long", {
        file_id: "file-long",
        name: `${"deliveries-by-district-".padEnd(LONG_NAME_LENGTH, "and-hour-")}.pdf`,
        kind: "pdf",
        summary: "This file shows how many deliveries each district gets in an hour. ".repeat(LONG_SUMMARY_REPEATS),
    }),
    reference("ref-unsafe", { url: "javascript:alert(1)", name: "An address that does not open" }),
]
