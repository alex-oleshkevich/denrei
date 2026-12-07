import type { ResolvedFile, ResolveFile, UploadFile } from "../types"

export const IMAGE_ID = "0b5f3c1e-7a2d-4c88-9d41-2f6e8a1b3c4d"
export const VIDEO_ID = "1c6a4d2f-8b3e-4d99-8e52-3a7f9b2c4d5e"
export const AUDIO_ID = "2d7b5e3a-9c4f-4eaa-9f63-4b8a0c3d5e6f"
export const FILE_ID = "3e8c6f4b-0d5a-4fbb-8a74-5c9b1d4e6f70"
export const LONG_NAME_ID = "4f9d7a5c-1e6b-40cc-9b85-6dac2e5f7081"
export const MISSING_ID = "5a0e8b6d-2f7c-41dd-8c96-7ebd3f608192"

const IMAGE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#6d8fd6"/><circle cx="480" cy="110" r="46" fill="#f3d36b"/><path d="M0 360 160 180l120 120 90-80 270 140z" fill="#3b5a9a"/></svg>`
const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA="
const LONG_NAME = "quarterly-payment-retry-analysis-with-a-very-long-descriptive-file-name-final-v3-reviewed.pdf"

export const SAMPLE_FILES: Record<string, ResolvedFile> = {
    [IMAGE_ID]: {
        url: `data:image/svg+xml,${encodeURIComponent(IMAGE_SVG)}`,
        mime: "image/svg+xml",
        name: "mountains.svg",
        size: 2_048,
    },
    [VIDEO_ID]: { url: "", mime: "video/mp4", name: "demo.mp4", size: 8_400_000 },
    [AUDIO_ID]: { url: SILENT_WAV, mime: "audio/wav", name: "standup.wav", size: 640_000 },
    [FILE_ID]: { url: "#", mime: "application/pdf", name: "retry-report.pdf", size: 183_500 },
    [LONG_NAME_ID]: { url: "#", mime: "application/pdf", name: LONG_NAME, size: 5_300_000_000 },
}

const uploadedFiles = new Map<string, ResolvedFile>()

export const uploadSampleFile: UploadFile = async (file) => {
    const file_id = crypto.randomUUID()
    uploadedFiles.set(file_id, { url: URL.createObjectURL(file), mime: file.type, name: file.name, size: file.size })
    return { file_id }
}

export const resolveSampleFile: ResolveFile = async (fileId) => SAMPLE_FILES[fileId] ?? uploadedFiles.get(fileId)

export const MEDIA_MARKDOWN = `Screenshot of the failing checkout:

![mountains.svg](file:${IMAGE_ID})

Recording and notes:

![demo.mp4](file:${VIDEO_ID})

![standup.wav](file:${AUDIO_ID})

![retry-report.pdf](file:${FILE_ID})

![gone.png](file:${MISSING_ID})`
