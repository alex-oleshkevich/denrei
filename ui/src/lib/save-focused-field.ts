// An editor saves on blur, and Safari and Firefox on macOS do not focus a clicked button.
export const saveFocusedField = () => {
    const field = document.activeElement
    if (!(field instanceof HTMLElement)) return
    field.blur()
    field.focus({ preventScroll: true })
}
