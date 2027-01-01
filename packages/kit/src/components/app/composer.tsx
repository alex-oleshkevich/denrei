import type { Menu } from "@base-ui/react/menu"
import type { BaseUIEvent } from "@base-ui/react/types"
import { ArrowUp, Mic, Paperclip, Square } from "lucide-react"
import {
    type ClipboardEvent,
    type KeyboardEvent,
    type MouseEvent,
    memo,
    type ReactNode,
    type Ref,
    useEffect,
    useEffectEvent,
    useId,
    useImperativeHandle,
    useMemo,
    useRef,
    useState,
} from "react"
import { PHONE_KEYBOARD_QUERY } from "../../hooks/use-is-mobile"
import { useDictation } from "../../lib/use-dictation"
import { cn } from "../../lib/utils"
import { Button } from "../ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "../ui/dropdown-menu"
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "../ui/input-group"
import { useSheetMenu } from "../ui/mobile-sheet"
import { toast } from "../ui/toast"
import { type RowMenuAction, RowMenuItems } from "./row-menu"

export type ComposerCommand = { name: string; description: string }

export type ComposerProps = {
    "aria-label": string
    placeholder: string
    onSubmit: (text: string) => Promise<unknown> | undefined
    disabled?: boolean
    canSubmit?: boolean
    hint?: ReactNode
    autoFocus?: boolean
    chips?: ReactNode
    attachments?: ReactNode
    onAddFiles?: (files: File[]) => void
    accept?: string
    commands?: readonly ComposerCommand[]
    sendLabel?: string
    showsSendLabel?: boolean
    sendMenu?: () => readonly RowMenuAction[]
    onCancel?: () => void
    onStop?: () => void
    /** Keeps the typed text outside the box, so it outlives the box. */
    draft?: ComposerDraft
    ref?: Ref<ComposerHandle>
}

/** `text` is read once, when the box appears; `onChange` follows what is in it. */
export type ComposerDraft = { text: string; onChange: (text: string) => void }

export type ComposerHandle = {
    submit(): void
    getText(): string
    setText(text: string): void
    /** Adds a ready-made prompt after what the person already typed, and never sends it. */
    fill(prompt: string): void
    focus(): void
}

const IGNORE_CHOICE = () => undefined
const NO_COMMANDS: readonly ComposerCommand[] = []
const MENU_CLASS =
    "absolute inset-x-0 bottom-full z-10 mb-1.5 max-h-60 overflow-y-auto rounded-card border border-line-secondary bg-popover p-1 shadow-high"
const SLASH_QUERY = /^\/(\S*)$/

type SendButtonProps = {
    label: string
    showsLabel: boolean
    isDisabled: boolean
    onSend: () => void
    getMenu?: () => readonly RowMenuAction[]
    onStop?: () => void
}

function SendButton({ label, showsLabel, isDisabled, onSend, getMenu, onStop }: SendButtonProps) {
    const menu = useSheetMenu()

    const handle = {
        openChange(next: boolean, details: Menu.Root.ChangeEventDetails) {
            if (next && details.reason === "trigger-press") return
            menu.setOpen(next)
        },
        contextMenu(event: MouseEvent<HTMLButtonElement>) {
            event.preventDefault()
            menu.setOpen(true)
        },
        // Base UI opens at the last item on ArrowUp; the menu opens at its first
        keyDown(event: BaseUIEvent<KeyboardEvent<HTMLButtonElement>>) {
            if (event.key !== "ArrowUp") return
            event.preventDefault()
            event.preventBaseUIHandler()
            event.currentTarget.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
        },
    }

    const menuProps = {
        onContextMenu: handle.contextMenu,
        onKeyDown: handle.keyDown,
    }

    if (onStop) {
        return (
            <Button
                size="icon-sm"
                variant="secondary"
                aria-label="Stop"
                onClick={onStop}
                className="rounded-full max-md:col-start-3 max-md:row-start-2"
            >
                <Square className="fill-current" />
            </Button>
        )
    }

    const button = (
        <Button
            size={showsLabel ? "sm" : "icon-sm"}
            aria-label={label}
            disabled={isDisabled}
            onClick={onSend}
            className={cn(
                "rounded-full max-md:col-start-3 max-md:row-start-2",
                showsLabel &&
                    "disabled:border-line-secondary disabled:bg-transparent disabled:text-fg-secondary disabled:opacity-100",
                getMenu && "select-none [-webkit-touch-callout:none]",
            )}
            {...(getMenu && menuProps)}
        >
            <ArrowUp />
            {showsLabel && label}
        </Button>
    )

    if (!getMenu) return button

    return (
        <DropdownMenu
            open={menu.isOpen}
            onOpenChange={handle.openChange}
            onOpenChangeComplete={menu.onOpenChangeComplete}
        >
            <DropdownMenuTrigger render={button} />
            {menu.isRendered && (
                <DropdownMenuContent align="end" side="top" className="w-auto min-w-56 max-w-80">
                    <RowMenuItems actions={getMenu()} isClosing={!menu.isOpen} onChoose={IGNORE_CHOICE} />
                </DropdownMenuContent>
            )}
        </DropdownMenu>
    )
}

export const Composer = memo(function Composer({
    "aria-label": ariaLabel,
    placeholder,
    onSubmit,
    disabled,
    canSubmit = true,
    hint,
    autoFocus,
    chips,
    attachments,
    onAddFiles,
    accept,
    commands = NO_COMMANDS,
    sendLabel = "Send",
    showsSendLabel = false,
    sendMenu,
    onCancel,
    onStop,
    draft,
    ref,
}: ComposerProps) {
    const [text, setText] = useState(draft?.text ?? "")
    const [isSending, setSending] = useState(false)
    const [dismissedText, setDismissedText] = useState<string | null>(null)
    const [highlighted, setHighlighted] = useState<string | null>(null)
    const fileInput = useRef<HTMLInputElement>(null)
    const textarea = useRef<HTMLTextAreaElement>(null)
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
        if (autoFocus && !disabled) textarea.current?.focus()
    }, [autoFocus, disabled])

    const keepDraft = useEffectEvent((typed: string) => draft?.onChange(typed))
    useEffect(() => {
        keepDraft(text)
    }, [text])

    useEffect(() => {
        if (dictation.error) toast.add({ title: "Microphone access is blocked.", type: "error" })
    }, [dictation.error])

    const send = () => {
        const value = text.trim()
        if (!value || disabled || isSending || !canSubmit) return
        const sent = text
        setSending(true)
        Promise.resolve(onSubmit(value))
            .then(
                () => setText((current) => (current.startsWith(sent) ? current.slice(sent.length) : current)),
                () => undefined,
            )
            .finally(() => setSending(false))
    }

    useImperativeHandle(ref, () => ({
        submit: send,
        getText: () => text,
        setText,
        fill: (prompt) => {
            setText([text.trim(), prompt].filter(Boolean).join("\n\n"))
            textarea.current?.focus()
        },
        focus: () => textarea.current?.focus(),
    }))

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
        if (event.key === "Escape" && onCancel) {
            event.preventDefault()
            onCancel()
            return
        }
        // Phone keyboards have no Shift+Enter, so Enter adds a line there, as in the comment box.
        if (event.key !== "Enter" || event.shiftKey || window.matchMedia(PHONE_KEYBOARD_QUERY).matches) return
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
                    <p className={`${MENU_CLASS} px-4 py-2 text-fg-tertiary text-ui`}>No matching command</p>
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
                                className="press-row flex h-item cursor-default items-center gap-3 rounded-md px-3 text-fg-secondary text-ui max-md:text-row aria-selected:bg-band aria-selected:text-fg-primary"
                            >
                                <span className="shrink-0 font-medium text-fg-primary">/{command.name}</span>
                                <span className="min-w-0 truncate text-fg-tertiary">{command.description}</span>
                            </div>
                        ))}
                    </div>
                ))}
            <InputGroup className="rounded-card border-line-secondary bg-panel shadow-card has-disabled:bg-panel has-disabled:opacity-100 max-md:grid max-md:grid-cols-[auto_1fr_auto] max-md:items-end max-md:gap-2 max-md:p-2 dark:bg-panel dark:has-disabled:bg-panel">
                {attachments && (
                    <InputGroupAddon
                        align="block-start"
                        className="px-3 pb-0 font-normal text-meta max-md:col-span-3 max-md:px-1.5 max-md:pt-0"
                    >
                        {attachments}
                    </InputGroupAddon>
                )}
                <div className="relative w-full min-w-0 max-md:col-start-2 max-md:row-start-2">
                    <InputGroupTextarea
                        ref={textarea}
                        value={text}
                        disabled={disabled}
                        onChange={(event) => setText(event.target.value)}
                        onKeyDown={onKeyDown}
                        onPaste={onPaste}
                        placeholder={placeholder}
                        aria-label={ariaLabel}
                        aria-controls={isMenuOpen && active ? menuId : undefined}
                        aria-activedescendant={isMenuOpen && active ? `${menuId}-${active.name}` : undefined}
                        className="max-h-40 min-h-16 px-4 pt-3.5 pr-12 text-body text-fg-primary placeholder:text-fg-tertiary max-md:max-h-[40dvh] max-md:min-h-touch max-md:py-2.5 max-md:pl-1"
                    />
                    {dictation.isSupported && (
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={dictation.isListening ? "Stop dictation" : "Dictate"}
                            title="Dictate. Your browser may send the audio to its speech service."
                            disabled={disabled}
                            onClick={dictation.isListening ? dictation.stop : dictation.start}
                            className={cn(
                                "absolute top-3 right-3 max-md:top-auto max-md:right-1 max-md:bottom-0",
                                dictation.isListening && "text-error",
                            )}
                        >
                            <Mic />
                        </Button>
                    )}
                </div>
                <InputGroupAddon
                    align="block-end"
                    className="flex-wrap gap-2 px-3 pb-3 font-normal text-fg-tertiary text-meta max-md:contents"
                >
                    <span
                        className={cn(
                            "flex min-w-0 flex-wrap items-center gap-2 max-md:order-3 max-md:col-span-3 max-md:row-start-3 max-md:px-1.5",
                            onCancel && "max-md:col-span-2",
                        )}
                    >
                        {chips}
                    </span>
                    <span className="ml-auto flex shrink-0 items-center gap-2 max-md:contents">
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
                                    className="max-md:col-start-1 max-md:row-start-2"
                                >
                                    <Paperclip />
                                </Button>
                            </>
                        )}
                        {onCancel && (
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={disabled}
                                onClick={onCancel}
                                className="max-md:col-start-3 max-md:row-start-3"
                            >
                                Cancel
                            </Button>
                        )}
                        <SendButton
                            label={sendLabel}
                            showsLabel={showsSendLabel}
                            isDisabled={Boolean(disabled) || isSending || !canSubmit || !text.trim()}
                            onSend={send}
                            getMenu={sendMenu}
                            onStop={text.trim() ? undefined : onStop}
                        />
                    </span>
                </InputGroupAddon>
            </InputGroup>
            {hint && <p className="text-fg-tertiary text-meta">{hint}</p>}
        </div>
    )
})
