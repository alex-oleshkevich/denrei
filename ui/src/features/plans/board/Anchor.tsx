import { Handle, Position } from "@xyflow/react"

/** React Flow ties an arrow to a handle. Arrows find their own side of the item, so one hidden handle is enough. */
export function Anchor() {
    return <Handle type="source" position={Position.Top} isConnectable={false} className="invisible!" />
}
