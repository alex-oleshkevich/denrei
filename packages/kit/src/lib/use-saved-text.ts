import { useEffect, useRef } from "react"

/** Shows newly saved text in an uncontrolled field, unless the person changed the field since the last save. */
export function useSavedText(saved: string) {
    const field = useRef<HTMLTextAreaElement>(null)
    const lastSaved = useRef(saved)

    useEffect(() => {
        if (field.current && field.current.value === lastSaved.current) field.current.value = saved
        lastSaved.current = saved
    }, [saved])

    return field
}
