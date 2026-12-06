export const LAZY_FROM_FILES = 40
const HEADER_PX = 48
const LINE_PX = 20

export const shouldLazyLoad = (fileCount: number) => fileCount > LAZY_FROM_FILES

export const estimateFileHeight = (lineCount: number, collapsed: boolean) => HEADER_PX + (collapsed ? 0 : lineCount * LINE_PX)
