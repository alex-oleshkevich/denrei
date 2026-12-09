import { SmilePlus } from "lucide-react"
import { memo, useState } from "react"
import { Button } from "../ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"

export type EmojiPickerProps = {
    value: string | null
    options: readonly string[]
    onChange: (emoji: string | null) => void
    label: string
    removeLabel: string
}

export const EmojiPicker = memo(function EmojiPicker({
    value,
    options,
    onChange,
    label,
    removeLabel,
}: EmojiPickerProps) {
    const [open, setOpen] = useState(false)
    const choose = (emoji: string | null) => {
        onChange(emoji)
        setOpen(false)
    }
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                render={
                    <button
                        type="button"
                        aria-label={label}
                        className="grid size-12 place-items-center rounded-lg text-glyph-lg text-fg-tertiary outline-none transition-colors duration-150 hover:bg-band hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus aria-expanded:bg-band"
                    >
                        {value ?? <SmilePlus aria-hidden className="size-5" />}
                    </button>
                }
            />
            <PopoverContent align="start" aria-label={label} className="w-[248px] gap-1 rounded-lg p-2 shadow-medium">
                <div role="listbox" aria-label={label} className="grid grid-cols-8 gap-0.5">
                    {options.map((emoji) => (
                        <button
                            key={emoji}
                            type="button"
                            role="option"
                            aria-selected={emoji === value}
                            onClick={() => choose(emoji)}
                            className="grid size-control place-items-center rounded-md text-glyph-md outline-none hover:bg-band focus-visible:ring-2 focus-visible:ring-focus aria-selected:bg-band"
                        >
                            {emoji}
                        </button>
                    ))}
                </div>
                {value && (
                    <Button variant="ghost" onClick={() => choose(null)} className="mt-1 w-full justify-start">
                        {removeLabel}
                    </Button>
                )}
            </PopoverContent>
        </Popover>
    )
})
