import { ArrowUp, Mic, Paperclip } from "lucide-react"
import {
    type ClipboardEvent,
    type KeyboardEvent,
    memo,
    type ReactNode,
    type Ref,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
} from "react"
import { useDictation } from "../../lib/use-dictation"
import { Button } from "../ui/button"
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "../ui/input-group"
import { Kbd } from "../ui/kbd"
import { toast } from "../ui/toast"

export type ComposerCommand = { name: string; description: string }

export type ComposerProps = {
    "aria-label": string
    placeholder: string
    onSubmit: (text: string) => Promise<unknown> | undefined
    disabled?: boolean
    canSubmit?: boolean
    hint?: ReactNode
    chips?: ReactNode
    attachments?: ReactNode
    onAddFiles?: (files: File[]) => void
    accept?: string
    commands?: readonly ComposerCommand[]
    inputRef?: Ref<HTMLTextAreaElement>
}

const NO_COMMANDS: readonly ComposerCommand[] = []
const MENU_CLASS =
    "absolute inset-x-0 bottom-full z-10 mb-1.5 max-h-60 overflow-y-auto rounded-card border border-line-secondary bg-popover p-1 shadow-high"
const SLASH_QUERY = /^\/(\S*)$/

export const Composer = memo(function Composer({
    "aria-label": ariaLabel,
    placeholder,
    onSubmit,
    disabled,
    canSubmit = true,
    hint,
    chips,
    attachments,
    onAddFiles,
    accept,
    commands = NO_COMMANDS,
    inputRef,
}: ComposerProps) {
    const [text, setText] = useState("")
    const [isSending, setSending] = useState(false)
    const [dismissedText, setDismissedText] = useState<string | null>(null)
    const [highlighted, setHighlighted] = useState<string | null>(null)
    const fileInput = useRef<HTMLInputElement>(null)
    const menuId = useId()
    const dictation = useDictation((spoken) => setText((current) => (current ? `${current} ${spoken}` : spoken)))

    const query = commands.length > 0 ? SLASH_QUERY.exec(text)?.[1]?.toLowerCase() : undefined
    const isMenuOpen = query !== undefined && dismissedText !== text
    const matches = useMemo(
        () => (query === undefined ? NO_COMMANDS : commands.filter((command) => command.name.startsWith(query))),
        [commands, query],
    )
    const active = matches.find((command) => command.name === highlighted) ?? matches[0]

    useEffect(() => {
        if (dictation.error) toast.add({ title: "Microphone access is blocked.", type: "error" })
    }, [dictation.error])

    const send = () => {
        const value = text.trim()
        if (!value || disabled || isSending || !canSubmit) return
        setSending(true)
        Promise.resolve(onSubmit(value))
            .then(
                () => setText(""),
                () => undefined,
            )
            .finally(() => setSending(false))
    }

    const insert = (command: ComposerCommand) => setText(`/${command.name} `)

    const moveHighlight = (step: number) =>
        setHighlighted((current) => {
            const names = matches.map((command) => command.name)
            const index = names.indexOf(current ?? names[0] ?? "")
            return names[(index + step + names.length) % names.length] ?? null
        })

    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.nativeEvent.isComposing) return
        if (isMenuOpen && event.key === "Escape") {
            event.preventDefault()
            setDismissedText(text)
            return
        }
        if (isMenuOpen && active) {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault()
                moveHighlight(event.key === "ArrowDown" ? 1 : -1)
                return
            }
            if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
                event.preventDefault()
                insert(active)
                return
            }
        }
        if (event.key !== "Enter" || event.shiftKey) return
        event.preventDefault()
        send()
    }

    const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
        const files = Array.from(event.clipboardData.files)
        if (!onAddFiles || files.length === 0) return
        event.preventDefault()
        onAddFiles(files)
    }

    return (
        <div className="@container relative flex flex-col gap-1.5">
            {isMenuOpen &&
                (matches.length === 0 ? (
                    <p className={`${MENU_CLASS} text-fg-tertiary text-ui`}>No matching command</p>
                ) : (
                    <div
                        id={menuId}
                        role="listbox"
                        aria-label="Commands"
                        tabIndex={-1}
                        onMouseDown={(event) => event.preventDefault()}
                        className={MENU_CLASS}
                    >
                        {matches.map((command) => (
                            // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are handled on the textarea, which keeps focus
                            <div
                                key={command.name}
                                id={`${menuId}-${command.name}`}
                                role="option"
                                tabIndex={-1}
                                aria-selected={command === active}
                                onClick={() => insert(command)}
                                onPointerMove={() => setHighlighted(command.name)}
                                className="flex h-item cursor-default items-center gap-3 rounded-md px-2.5 text-fg-secondary text-ui aria-selected:bg-band aria-selected:text-fg-primary"
                            >
                                <span className="shrink-0 font-medium text-fg-primary">/{command.name}</span>
                                <span className="min-w-0 truncate text-fg-tertiary">{command.description}</span>
                            </div>
                        ))}
                    </div>
                ))}
            <InputGroup className="rounded-card border-line-secondary bg-panel shadow-card has-disabled:bg-panel has-disabled:opacity-100 dark:bg-panel dark:has-disabled:bg-panel">
                {attachments && (
                    <InputGroupAddon align="block-start" className="font-normal text-meta">
                        {attachments}
                    </InputGroupAddon>
                )}
                <InputGroupTextarea
                    ref={inputRef}
                    value={text}
                    rows={1}
                    disabled={disabled}
                    onChange={(event) => setText(event.target.value)}
                    onKeyDown={onKeyDown}
                    onPaste={onPaste}
                    placeholder={placeholder}
                    aria-label={ariaLabel}
                    aria-controls={isMenuOpen && active ? menuId : undefined}
                    aria-activedescendant={isMenuOpen && active ? `${menuId}-${active.name}` : undefined}
                    className="max-h-40 min-h-control px-3 pt-2.5 text-body text-fg-primary placeholder:text-fg-quaternary"
                />
                <InputGroupAddon align="block-end" className="flex-wrap gap-2 font-normal text-fg-tertiary text-meta">
                    {chips}
                    <span className="ml-auto flex items-center gap-2">
                        <span className="flex items-center gap-1 @max-sm:hidden">
                            <Kbd>↵</Kbd> send · <Kbd>⇧ ↵</Kbd> new line
                        </span>
                        {onAddFiles && (
                            <>
                                <input
                                    ref={fileInput}
                                    type="file"
                                    multiple
                                    hidden
                                    accept={accept}
                                    onChange={(event) => {
                                        onAddFiles(Array.from(event.target.files ?? []))
                                        event.target.value = ""
                                    }}
                                />
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label="Attach files"
                                    disabled={disabled}
                                    onClick={() => fileInput.current?.click()}
                                >
                                    <Paperclip />
                                </Button>
                            </>
                        )}
                        {dictation.isSupported && (
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={dictation.isListening ? "Stop dictation" : "Dictate"}
                                title="Dictate. Your browser may send the audio to its speech service."
                                disabled={disabled}
                                onClick={dictation.isListening ? dictation.stop : dictation.start}
                                className={dictation.isListening ? "text-error" : undefined}
                            >
                                <Mic />
                            </Button>
                        )}
                        <Button
                            size="icon-sm"
                            aria-label="Send"
                            disabled={disabled || isSending || !canSubmit || !text.trim()}
                            onClick={send}
                            className="rounded-full"
                        >
                            <ArrowUp />
                        </Button>
                    </span>
                </InputGroupAddon>
            </InputGroup>
            {hint && <p className="text-fg-tertiary text-meta">{hint}</p>}
        </div>
    )
})
