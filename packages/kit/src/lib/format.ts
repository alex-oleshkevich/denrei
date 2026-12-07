const SIZE_UNITS = ["B", "KB", "MB", "GB"]
const SIZE_STEP = 1024

export function formatBytes(bytes: number) {
    let unit = 0
    let value = bytes
    while (value >= SIZE_STEP && unit < SIZE_UNITS.length - 1) {
        value /= SIZE_STEP
        unit += 1
    }
    return `${unit === 0 ? value : value.toFixed(1)} ${SIZE_UNITS[unit]}`
}
