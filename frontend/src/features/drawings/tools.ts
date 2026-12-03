import {
  Activity,
  ArrowUpRight,
  Brush,
  Columns2,
  GitCommitHorizontal,
  type LucideIcon,
  Minus,
  MoveHorizontal,
  MoveUpRight,
  RectangleHorizontal,
  Slash,
  Ruler,
  SeparatorVertical,
  StickyNote,
  Tag,
  TrendingUp,
  Type,
} from 'lucide-react'

export interface DrawingTool {
  name: string // overlay name
  label: string
  icon: LucideIcon
}

export interface ToolGroup {
  id: string
  label: string
  tools: DrawingTool[]
}

export const TOOL_GROUPS: ToolGroup[] = [
  {
    id: 'lines',
    label: 'Lines',
    tools: [
      { name: 'line', label: 'Line', icon: Slash },
      { name: 'segment', label: 'Trend line', icon: TrendingUp },
      { name: 'rayLine', label: 'Ray', icon: MoveUpRight },
      { name: 'straightLine', label: 'Extended line', icon: ArrowUpRight },
      { name: 'horizontalStraightLine', label: 'Horizontal line', icon: Minus },
      { name: 'horizontalRayLine', label: 'Horizontal ray', icon: MoveHorizontal },
      { name: 'verticalStraightLine', label: 'Vertical line', icon: SeparatorVertical },
      { name: 'priceLine', label: 'Price line', icon: Tag },
    ],
  },
  {
    id: 'channels',
    label: 'Channels',
    tools: [
      { name: 'parallelStraightLine', label: 'Parallel channel', icon: Columns2 },
      { name: 'priceChannelLine', label: 'Price channel', icon: GitCommitHorizontal },
    ],
  },
  {
    id: 'fib',
    label: 'Fibonacci',
    tools: [{ name: 'fibonacciLine', label: 'Fib retracement', icon: Activity }],
  },
  {
    id: 'shapes',
    label: 'Shapes',
    tools: [
      { name: 'rectangle', label: 'Rectangle', icon: RectangleHorizontal },
      { name: 'brush', label: 'Brush', icon: Brush },
    ],
  },
  {
    id: 'annotate',
    label: 'Annotation',
    tools: [
      { name: 'textNote', label: 'Text', icon: Type },
      { name: 'simpleAnnotation', label: 'Callout', icon: StickyNote },
    ],
  },
  {
    id: 'measure',
    label: 'Measure',
    tools: [{ name: 'priceRange', label: 'Price range', icon: Ruler }],
  },
]

export const ALL_TOOLS = TOOL_GROUPS.flatMap((g) => g.tools)

/** Drawings whose price at a given time is well defined (usable for alerts). */
export const ALERTABLE = new Set([
  'line',
  'segment',
  'rayLine',
  'straightLine',
  'horizontalStraightLine',
  'horizontalRayLine',
  'horizontalSegment',
  'priceLine',
])

export const DRAWING_GROUP = 'drawings'

/** Not an overlay: while active, clicking a drawing deletes it. */
export const ERASER = 'eraser'

/** Two-point lines that snap straight while Shift is held. */
export const SNAPPING = new Set(['line', 'segment'])
