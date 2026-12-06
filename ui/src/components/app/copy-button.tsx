import { Check, Copy } from "lucide-react"
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { copyToClipboard } from "@/lib/clipboard"

const CHECK_MS = 1500

export type CopyButtonProps = Omit<ComponentProps<typeof Button>, "children" | "onClick"> & {
    text: string | (() => string)
    /** Names the thing in the toast ("Copied <what>") and the default label ("Copy <what>"). */
    what: string
    label?: string
    icon?: ReactNode
}

export function CopyButton({ text, what, label = `Copy ${what}`, icon = <Copy />, ...props }: CopyButtonProps) {
    const [done, setDone] = useState(false)
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
    useEffect(() => () => clearTimeout(timer.current), [])
    return (
        <Button
            variant="ghost"
            size="icon-sm"
            {...props}
            aria-label={label}
            title={label}
            onClick={async () => {
                const ok = await copyToClipboard(typeof text === "function" ? text() : text, what)
                if (!ok) return
                setDone(true)
                clearTimeout(timer.current)
                timer.current = setTimeout(() => setDone(false), CHECK_MS)
            }}
        >
            {done ? <Check className="text-fg-primary" /> : icon}
        </Button>
    )
}
