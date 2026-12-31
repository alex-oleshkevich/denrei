import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Button } from "@denrei/kit/components/ui/button"
import type { ThemeMode } from "@denrei/kit/theme"
import {
    AlignCenterHorizontal,
    AlignCenterVertical,
    AlignEndHorizontal,
    AlignEndVertical,
    AlignStartHorizontal,
    AlignStartVertical,
    ArrowDown,
    ArrowRight,
    CircleHelp,
    Component as ComponentIcon,
    Moon,
    Plus,
    StretchHorizontal,
    StretchVertical,
    Sun,
} from "lucide-react"
import { memo, type ReactNode, useDeferredValue } from "react"
import { catalogEntry } from "../catalog/catalog"
import type { Direction } from "../catalog/catalog-types"
import { DEVICE_SIZE, type Device, type Mockup, type Part } from "../design-types"
import { DeviceIcon } from "../mockups/mockup-parts"
import { MOCKUP_NAME_MAX_LENGTH } from "../mockups/mockups-data"
import { ownComponentOf } from "../own-components"
import { useEditor, useEditorState } from "./editor-state"
import { DraftField, type IconChoice, IconChoices, OptionField, OptionRow } from "./OptionField"
import type { Spot } from "./part-changes"
import { optionsOf, typeName } from "./part-text"
import { directionIn, idsIn, slotsOf } from "./part-tree"
import { SizeFields } from "./SizeFields"
import { useSameItems } from "./use-same-items"

const DEVICES = (Object.keys(DEVICE_SIZE) as Device[]).map((value) => ({
    value,
    label: `${DEVICE_SIZE[value].label}, ${DEVICE_SIZE[value].width} px`,
}))

const THEMES: readonly IconChoice<ThemeMode>[] = [
    { value: "light", label: "Light", icon: <Sun /> },
    { value: "dark", label: "Dark", icon: <Moon /> },
]

const DIRECTIONS = [
    { value: "column", label: "Down", icon: <ArrowDown /> },
    { value: "row", label: "Across", icon: <ArrowRight /> },
]
const alignIcons = (isRow: boolean) => [
    { value: "stretch", label: "Stretch", icon: isRow ? <StretchVertical /> : <StretchHorizontal /> },
    { value: "start", label: "Start", icon: isRow ? <AlignStartHorizontal /> : <AlignStartVertical /> },
    { value: "center", label: "Center", icon: isRow ? <AlignCenterHorizontal /> : <AlignCenterVertical /> },
    { value: "end", label: "End", icon: isRow ? <AlignEndHorizontal /> : <AlignEndVertical /> },
]

const NO_SCREEN = "none"

const stackIcons = ({ type, props }: Pick<Part, "type" | "props">, name: string) => {
    if (type !== "Stack") return undefined
    if (name === "direction") return DIRECTIONS
    return name === "align" ? alignIcons(props.direction === "row") : undefined
}

export type OptionsPanelProps = {
    mockups: readonly Mockup[]
    components: readonly Mockup[]
    theme: ThemeMode
    onThemeChange: (theme: ThemeMode) => void
    getActions: () => readonly RowMenuAction[]
    onAdd: (spot: Spot, label: string) => void
    onEditComponent: (component: Mockup) => void
}

/** The options of the selected part, or of the screen when no part is selected. */
export function OptionsPanel({ mockups: latestMockups, ...shared }: OptionsPanelProps) {
    // The screen shows an edit first, and the fields follow a moment later.
    const selected = useDeferredValue(useEditorState((state) => state.selected))
    const mockups = useDeferredValue(latestMockups)
    const mockup = mockups.find(({ mockup_id }) => mockup_id === selected?.mockup_id)
    const parts = mockup?.content.parts ?? {}
    const part_id = selected?.part_id ?? null
    const part = part_id === null ? undefined : parts[part_id]
    // An edit changes the open screen only, so both lists stay the same.
    const otherScreens = useSameItems(mockups.filter((own) => own.kind === "screen" && own !== mockup))
    const emptySlots = useSameItems(
        part && part_id
            ? slotsOf(parts, part_id).filter(({ name }) => idsIn(parts, { parent: part_id, slot: name }).length === 0)
            : [],
    )
    if (!selected || !mockup)
        return <p className="p-4 text-fg-tertiary text-ui">Select a screen or a part to see its options.</p>

    return (
        <div data-keys="panel" data-options className="min-h-0 flex-1 overflow-y-auto">
            {part && part_id && (
                <PartOptions
                    key={`${mockup.mockup_id}/${part_id}`}
                    mockup_id={mockup.mockup_id}
                    part_id={part_id}
                    type={part.type}
                    props={part.props}
                    opens_id={part.opens_id}
                    direction={directionIn(parts, part.place)}
                    emptySlots={emptySlots}
                    otherScreens={otherScreens}
                    {...shared}
                />
            )}
            {/* A new part is selected a moment before its screen has it. */}
            {!part_id && <ScreenOptions key={mockup.mockup_id} mockup={mockup} {...shared} />}
        </div>
    )
}

type PanelHeadProps = { icon: ReactNode; title: string; children?: ReactNode }

function PanelHead({ icon, title, children }: PanelHeadProps) {
    return (
        <header className="flex h-10 items-center gap-2 pr-1.5 pl-3">
            <span className="shrink-0 text-fg-tertiary [&_svg]:size-3.5">{icon}</span>
            <h3 className="min-w-0 truncate font-medium text-fg-primary text-ui">{title}</h3>
            <span className="ml-auto shrink-0">{children}</span>
        </header>
    )
}

type PanelGroupProps = { label: string; children: ReactNode }

function PanelGroup({ label, children }: PanelGroupProps) {
    return (
        <section aria-label={label} className="flex flex-col gap-2 border-line-secondary border-t px-3 py-3">
            {children}
        </section>
    )
}

type SourceProps = { component: Mockup }

function Source({ component }: SourceProps) {
    return component.source_path && <p className="break-all text-fg-tertiary text-meta">{component.source_path}</p>
}

type SharedProps = Omit<OptionsPanelProps, "mockups">

type PartOptionsProps = SharedProps &
    Pick<Part, "type" | "props" | "opens_id"> & {
        mockup_id: string
        part_id: string
        direction: Direction
        emptySlots: readonly { name: string; label: string }[]
        otherScreens: readonly Mockup[]
    }

/** Without the place of the part, so moving it draws nothing here. */
const PartOptions = memo(function PartOptions({
    mockup_id,
    part_id,
    type,
    props,
    opens_id,
    direction,
    emptySlots,
    otherScreens,
    components,
    getActions,
    onAdd,
    onEditComponent,
}: PartOptionsProps) {
    const editor = useEditor()
    const part = { type, props }
    const component = ownComponentOf(type, components)
    const entry = catalogEntry(type)
    const Icon = component ? ComponentIcon : (entry?.icon ?? CircleHelp)
    const options = optionsOf(part, components)
    const setProps = (change: Parameters<typeof editor.setProps>[2]) => editor.setProps(mockup_id, part_id, change)

    return (
        <>
            <PanelHead icon={<Icon aria-hidden />} title={typeName(type, components)}>
                <RowMenu label="Part actions" getActions={getActions} />
            </PanelHead>
            {component && (
                <PanelGroup label="Component">
                    <Source component={component} />
                    <Button variant="outline" size="sm" onClick={() => onEditComponent(component)}>
                        Edit component
                    </Button>
                </PanelGroup>
            )}
            {!component && !entry && (
                <p className="border-line-secondary border-t px-3 py-3 text-fg-tertiary text-ui">
                    This component is gone, so it has no options. Delete it or add another one in its place.
                </p>
            )}
            {options.length > 0 && (
                <PanelGroup label="Options">
                    {options.map(({ name, option }) => (
                        <OptionField
                            key={name}
                            option={option}
                            value={props[name]}
                            icons={stackIcons(part, name)}
                            onChange={(value) => setProps({ [name]: value })}
                        />
                    ))}
                </PanelGroup>
            )}
            {(component || entry) && (
                <PanelGroup label="Size">
                    <SizeFields
                        mockup_id={mockup_id}
                        part_id={part_id}
                        type={type}
                        props={props}
                        direction={direction}
                        onChange={setProps}
                    />
                </PanelGroup>
            )}
            <PanelGroup label="In Play">
                <OpensField mockup_id={mockup_id} part_id={part_id} opens_id={opens_id} otherScreens={otherScreens} />
            </PanelGroup>
            {emptySlots.length > 0 && (
                <PanelGroup label="Empty places">
                    {emptySlots.map(({ name, label }) => (
                        <OptionRow key={name} label={label}>
                            <Button
                                variant="ghost"
                                size="sm"
                                aria-label={`Add to ${label.toLowerCase()}`}
                                onClick={() =>
                                    onAdd({ parent: part_id, slot: name, index: 0 }, `Add to ${label.toLowerCase()}`)
                                }
                            >
                                <Plus />
                                Add
                            </Button>
                        </OptionRow>
                    ))}
                </PanelGroup>
            )}
        </>
    )
})

type OpensFieldProps = Pick<PartOptionsProps, "mockup_id" | "part_id" | "opens_id" | "otherScreens">

function OpensField({ mockup_id, part_id, opens_id, otherScreens }: OpensFieldProps) {
    const editor = useEditor()
    const screens = otherScreens.map(({ mockup_id: value, name }) => ({ value, label: name }))
    const isMissing = opens_id !== undefined && !screens.some(({ value }) => value === opens_id)

    return (
        <OptionRow label="Opens screen">
            <OptionSelect
                label="Opens screen"
                value={opens_id ?? NO_SCREEN}
                options={[
                    { value: NO_SCREEN, label: "None" },
                    ...(isMissing ? [{ value: opens_id, label: "Missing screen" }] : []),
                    ...screens,
                ]}
                onChange={(next) => editor.setOpens(mockup_id, part_id, next === NO_SCREEN ? null : next)}
                className="flex-1"
            />
        </OptionRow>
    )
}

type ScreenOptionsProps = SharedProps & { mockup: Mockup }

function ScreenOptions({ mockup, theme, onThemeChange, getActions }: ScreenOptionsProps) {
    const editor = useEditor()
    const { kind, key, name, device, content } = mockup

    return (
        <>
            <PanelHead
                icon={kind === "component" ? <ComponentIcon aria-hidden /> : <DeviceIcon device={device} />}
                title={key ?? "Component"}
            >
                <RowMenu label={`Actions for ${name}`} getActions={getActions} />
            </PanelHead>
            <PanelGroup label={kind === "component" ? "Component" : "Screen"}>
                <Source component={mockup} />
                <DraftField
                    label="Name"
                    value={name}
                    maxLength={MOCKUP_NAME_MAX_LENGTH}
                    isRequired
                    onSave={(next) => editor.rename(mockup, next.trim())}
                />
                {kind === "screen" && (
                    <OptionRow label="Device">
                        <OptionSelect
                            label="Device"
                            value={device}
                            options={DEVICES}
                            onChange={(next) => editor.setDevice(mockup, next)}
                            className="flex-1"
                        />
                    </OptionRow>
                )}
                <OptionRow label="Theme">
                    <IconChoices label="Theme of all screens" value={theme} choices={THEMES} onChange={onThemeChange} />
                </OptionRow>
                {content.parts === null && (
                    <p className="text-fg-tertiary text-meta">
                        This screen is HTML, so its parts cannot be changed here.
                    </p>
                )}
            </PanelGroup>
        </>
    )
}
