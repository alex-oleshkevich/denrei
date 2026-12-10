const MAX_COLOR_LENGTH = 64
const CUSTOM_PROPERTY_REFERENCE = /\bvar\(/i
export const COLOR_CODE_CLASS = "color-code"
export const COLOR_CODE_VAR = "--color-code"

export function isColor(text: string) {
    const color = text.trim()
    return (
        color.length > 0 &&
        color.length <= MAX_COLOR_LENGTH &&
        !CUSTOM_PROPERTY_REFERENCE.test(color) &&
        CSS.supports("color", color)
    )
}
