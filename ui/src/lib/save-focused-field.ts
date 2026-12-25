// An editor saves on blur, and Safari and Firefox on macOS do not focus a clicked button.
export const saveFocusedField = () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}
