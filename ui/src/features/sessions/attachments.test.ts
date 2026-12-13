import { expect, test } from "vitest"
import { attachmentKind, attachmentProblem } from "./use-attachments"

const KIB = 1024
const MIB = 1024 * KIB

const fileOf = (name: string, type: string, bytes: number) => new File([new Uint8Array(bytes)], name, { type })

test("GIVEN a 21 MiB PNG WHEN checked THEN images are limited to 20 MiB", () => {
    expect(attachmentProblem(fileOf("big.png", "image/png", 21 * MIB), 0)).toBe("Too large. Images up to 20 MiB.")
})

test("GIVEN a 2 MiB server.log WHEN checked THEN text files are limited to 1 MiB", () => {
    expect(attachmentProblem(fileOf("server.log", "text/plain", 2 * MIB), 0)).toBe("Too large. Text files up to 1 MiB.")
})

test("GIVEN a PDF WHEN checked THEN the type is not allowed", () => {
    expect(attachmentProblem(fileOf("spec.pdf", "application/pdf", KIB), 0)).toBe(
        "Not supported. Only PNG, JPEG, GIF, WebP and text files.",
    )
})

test("GIVEN ten files already attached WHEN another is checked THEN the count wins over the type", () => {
    expect(attachmentProblem(fileOf("spec.pdf", "application/pdf", KIB), 10)).toBe(
        "Too many files. Up to 10 per message.",
    )
})

test("GIVEN a 1 MiB JPEG at count 3 WHEN checked THEN there is no problem", () => {
    expect(attachmentProblem(fileOf("photo.jpg", "image/jpeg", MIB), 3)).toBeNull()
})

test("GIVEN a 900 KiB main.rs with an empty type WHEN checked THEN there is no problem", () => {
    expect(attachmentProblem(fileOf("main.rs", "", 900 * KIB), 0)).toBeNull()
})

test("GIVEN main.ts reported as video/mp2t WHEN classified THEN it is text", () => {
    expect(attachmentKind({ name: "main.ts", type: "video/mp2t" })).toBe("text")
})

test("GIVEN a.pdf and a PNG and an upper-case extension WHEN classified THEN null, image and text", () => {
    expect(attachmentKind({ name: "a.pdf", type: "application/pdf" })).toBeNull()
    expect(attachmentKind({ name: "shot", type: "image/png" })).toBe("image")
    expect(attachmentKind({ name: "NOTES.MD", type: "" })).toBe("text")
})
