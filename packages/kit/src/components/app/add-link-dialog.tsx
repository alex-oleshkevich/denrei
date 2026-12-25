import { memo, useRef, useState } from "react"
import { Field, FieldDescription, FieldLabel } from "../ui/field"
import { Input } from "../ui/input"
import { DialogShell } from "./dialog-shell"

const URL_MAX_LENGTH = 2048
const NAME_MAX_LENGTH = 255

export type AddLinkDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    onAdd: (link: { url: string; name: string }) => void
}

function hostOf(address: string): string | undefined {
    try {
        const url = new URL(address)
        return url.protocol === "http:" || url.protocol === "https:" ? url.hostname : undefined
    } catch {
        return undefined
    }
}

export const AddLinkDialog = memo(function AddLinkDialog({ open, onOpenChange, onAdd }: AddLinkDialogProps) {
    const addressField = useRef<HTMLInputElement>(null)
    const [url, setUrl] = useState("")
    const [name, setName] = useState("")
    const address = url.trim()
    const host = hostOf(address)

    const change = (next: boolean) => {
        onOpenChange(next)
        if (!next) {
            setUrl("")
            setName("")
        }
    }

    return (
        <DialogShell
            open={open}
            onOpenChange={change}
            title="Add link"
            width={480}
            compact
            initialFocus={addressField}
            onSubmit={() => {
                if (!host) return
                onAdd({ url: address, name: name.trim() || host })
                change(false)
            }}
            primary={{ label: "Add link", disabled: !host }}
        >
            <Field data-invalid={address && !host ? true : undefined}>
                <FieldLabel htmlFor="link-address">Address</FieldLabel>
                <Input
                    ref={addressField}
                    id="link-address"
                    placeholder="https://"
                    value={url}
                    maxLength={URL_MAX_LENGTH}
                    aria-invalid={Boolean(address && !host)}
                    onChange={(event) => setUrl(event.target.value)}
                />
                {address && !host && <FieldDescription>Enter a full http or https address.</FieldDescription>}
            </Field>
            <Field>
                <FieldLabel htmlFor="link-name">Name</FieldLabel>
                <Input
                    id="link-name"
                    value={name}
                    maxLength={NAME_MAX_LENGTH}
                    onChange={(event) => setName(event.target.value)}
                />
                <FieldDescription>Defaults to the site name.</FieldDescription>
            </Field>
        </DialogShell>
    )
})
