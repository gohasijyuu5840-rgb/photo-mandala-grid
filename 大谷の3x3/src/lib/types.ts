export interface PhotoItem {
  id: string
  file: File
  dataUrl: string
  width: number
  height: number
}

export interface GridCell {
  id: string
  photoId: string | null
  // For fragmented/panorama photos, store the tile info
  tileInfo?: {
    sourcePhotoId: string
    tileRow: number  // 0 .. (spanRows-1)
    tileCol: number  // 0 .. (spanCols-1)
    gridSize: number // the N at time of placement (needed for legacy logic)
    spanRows?: number
    spanCols?: number
    cropMode?: "sync" | "independent"
  }
  // Cropping info for non-destructive crop
  cropInfo: {
    offsetX: number // percentage offset from center
    offsetY: number // percentage offset from center
    zoom: number    // 1 = fit, higher = zoomed in
  }
}

export type PanelMode = 'none' | 'crop' | 'placement'

export type PlacementStyle = 'single' | 'fragmented' | 'panorama'

// Grid size range: 3x3 to 10x10
export const GRID_SIZE_MIN = 3
export const GRID_SIZE_MAX = 10
export const GRID_SIZE_DEFAULT = 3
