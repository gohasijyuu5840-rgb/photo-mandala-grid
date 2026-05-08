"use client"

import type React from "react"
import { useState, useRef, useEffect, useCallback } from "react"
import { ZoomIn, Move, Grid3x3, Check, Link, Unlink } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { Label } from "@/components/ui/label"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import type { PhotoItem, GridCell, PanelMode, PlacementStyle } from "@/lib/types"

interface ToolsPanelProps {
  mode: PanelMode
  gridSize: number
  selectedPhoto: PhotoItem | null
  selectedCell: GridCell | null
  selectedCellIndex: number | null
  onUpdateCropInfo: (cropInfo: GridCell["cropInfo"]) => void
  onApplyPlacement: (
    photoId: string,
    style: PlacementStyle,
    selectedCells: number[]
  ) => void
  onClose: () => void
}

export function ToolsPanel({
  mode,
  gridSize,
  selectedPhoto,
  selectedCell,
  selectedCellIndex,
  onUpdateCropInfo,
  onApplyPlacement,
  onClose,
}: ToolsPanelProps) {
  if (mode === "none") {
    return (
      <div className="flex h-full flex-col bg-white border-l border-zinc-200 shadow-sm z-10 w-full relative">
        <div className="p-4 border-b border-zinc-200">
          <h2 className="text-[11px] font-bold uppercase tracking-widest text-zinc-500">ツール</h2>
        </div>
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="text-center text-zinc-400">
            <Grid3x3 className="h-10 w-10 mx-auto mb-4 opacity-30 text-zinc-400" />
            <p className="text-xs leading-relaxed">
              ライブラリの写真を選択して配置<br />
              またはグリッドの写真を選択して編集
            </p>
          </div>
        </div>
      </div>
    )
  }

  if (mode === "crop" && selectedCell && selectedPhoto) {
    return (
      <CropMode
        photo={selectedPhoto}
        cell={selectedCell}
        cellIndex={selectedCellIndex!}
        gridSize={gridSize}
        onUpdateCropInfo={onUpdateCropInfo}
        onClose={onClose}
      />
    )
  }

  if (mode === "placement" && selectedPhoto) {
    return (
      <PlacementMode
        photo={selectedPhoto}
        gridSize={gridSize}
        onApply={onApplyPlacement}
        onClose={onClose}
      />
    )
  }

  return null
}

// ── Mode A: クロップ編集 ──────────────────────────────────────────────────
function CropMode({
  photo,
  cell,
  cellIndex,
  gridSize,
  onUpdateCropInfo,
  onClose,
}: {
  photo: PhotoItem
  cell: GridCell
  cellIndex: number
  gridSize: number
  onUpdateCropInfo: (cropInfo: GridCell["cropInfo"], sync?: boolean, sourceId?: string, cropMode?: "sync" | "independent") => void
  onClose: () => void
}) {
  const isFragment = !!cell.tileInfo
  const defaultCropMode = cell.tileInfo?.cropMode || "sync"
  const [cropMode, setCropMode] = useState<"sync" | "independent">(defaultCropMode)
  const [zoom, setZoom] = useState(cell.cropInfo.zoom)
  const [offset, setOffset] = useState({
    x: cell.cropInfo.offsetX,
    y: cell.cropInfo.offsetY,
  })
  const [isDragging, setIsDragging] = useState(false)
  const [showGrid, setShowGrid] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const dragStartRef = useRef({ x: 0, y: 0 })
  const offsetStartRef = useRef({ x: 0, y: 0 })

  const spanRows = cell.tileInfo?.spanRows || cell.tileInfo?.gridSize || 1
  const spanCols = cell.tileInfo?.spanCols || cell.tileInfo?.gridSize || 1

  const getBounds = useCallback(() => {
    const containerRatio = spanCols / spanRows
    const aspectRatio = photo.width / photo.height
    let scaledWidth: number, scaledHeight: number

    // In virtual container coordinates, virtual container width = 1.
    if (aspectRatio > containerRatio) {
      scaledHeight = zoom
      scaledWidth = zoom * (aspectRatio / containerRatio)
    } else {
      scaledWidth = zoom
      scaledHeight = zoom * (containerRatio / aspectRatio)
    }

    if (!isFragment || cropMode === "sync") {
      const maxOffsetX = Math.max(0, (scaledWidth - 1) / (2 * scaledWidth))
      const maxOffsetY = Math.max(0, (scaledHeight - 1) / (2 * scaledHeight))
      return {
        minX: -maxOffsetX, maxX: maxOffsetX,
        minY: -maxOffsetY, maxY: maxOffsetY
      }
    } else {
      const { tileRow, tileCol } = cell.tileInfo!
      const maxX = (tileCol / spanCols - 0.5) / scaledWidth + 0.5
      const minX = ((tileCol + 1) / spanCols - 0.5) / scaledWidth - 0.5
      const maxY = (tileRow / spanRows - 0.5) / scaledHeight + 0.5
      const minY = ((tileRow + 1) / spanRows - 0.5) / scaledHeight - 0.5
      
      return {
        minX: Math.min(minX, maxX), maxX: Math.max(minX, maxX),
        minY: Math.min(minY, maxY), maxY: Math.max(minY, maxY)
      }
    }
  }, [photo.width, photo.height, zoom, spanCols, spanRows, cropMode, isFragment, cell.tileInfo])

  const clampOffset = useCallback(
    (x: number, y: number) => {
      const { minX, maxX, minY, maxY } = getBounds()
      return {
        x: Math.max(minX, Math.min(maxX, x)),
        y: Math.max(minY, Math.min(maxY, y)),
      }
    },
    [getBounds]
  )

  // ズームが変わったらオフセットをリクランプ
  useEffect(() => {
    const clamped = clampOffset(offset.x, offset.y)
    if (clamped.x !== offset.x || clamped.y !== offset.y) {
      setOffset(clamped)
    }
  }, [zoom, offset.x, offset.y, clampOffset])

  // 親コンポーネントへ同期
  useEffect(() => {
    if (isFragment) {
      onUpdateCropInfo({ offsetX: offset.x, offsetY: offset.y, zoom }, cropMode === "sync", cell.tileInfo?.sourcePhotoId, cropMode)
    } else {
      onUpdateCropInfo({ offsetX: offset.x, offsetY: offset.y, zoom })
    }
  }, [offset, zoom, cropMode, onUpdateCropInfo, isFragment, cell.tileInfo?.sourcePhotoId])

  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true)
    setShowGrid(true)
    dragStartRef.current = { x: e.clientX, y: e.clientY }
    offsetStartRef.current = { x: offset.x, y: offset.y }
  }

  const handleTouchStart = (e: React.TouchEvent) => {
    setIsDragging(true)
    setShowGrid(true)
    dragStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
    offsetStartRef.current = { x: offset.x, y: offset.y }
  }

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!isDragging || !containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const deltaX = ((e.clientX - dragStartRef.current.x) / rect.width) / (!isFragment || cropMode === "sync" ? 1 : spanCols)
      const deltaY = ((e.clientY - dragStartRef.current.y) / rect.height) / (!isFragment || cropMode === "sync" ? 1 : spanRows)
      const newOffset = clampOffset(
        offsetStartRef.current.x + deltaX,
        offsetStartRef.current.y + deltaY
      )
      setOffset(newOffset)
    },
    [isDragging, clampOffset, cropMode, isFragment, spanCols, spanRows]
  )

  const handleTouchMove = useCallback(
    (e: TouchEvent) => {
      if (!isDragging || !containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const deltaX = ((e.touches[0].clientX - dragStartRef.current.x) / rect.width) / (!isFragment || cropMode === "sync" ? 1 : spanCols)
      const deltaY = ((e.touches[0].clientY - dragStartRef.current.y) / rect.height) / (!isFragment || cropMode === "sync" ? 1 : spanRows)
      const newOffset = clampOffset(
        offsetStartRef.current.x + deltaX,
        offsetStartRef.current.y + deltaY
      )
      setOffset(newOffset)
    },
    [isDragging, clampOffset, cropMode, isFragment, spanCols, spanRows]
  )

  const handleMouseUp = useCallback(() => {
    setIsDragging(false)
    setShowGrid(false)
  }, [])

  useEffect(() => {
    if (isDragging) {
      window.addEventListener("mousemove", handleMouseMove)
      window.addEventListener("mouseup", handleMouseUp)
      window.addEventListener("touchmove", handleTouchMove)
      window.addEventListener("touchend", handleMouseUp)
      return () => {
        window.removeEventListener("mousemove", handleMouseMove)
        window.removeEventListener("mouseup", handleMouseUp)
        window.removeEventListener("touchmove", handleTouchMove)
        window.removeEventListener("touchend", handleMouseUp)
      }
    }
  }, [isDragging, handleMouseMove, handleMouseUp, handleTouchMove])

  // CSS transform でのプレビュー（非破壊）
  const getImageStyle = (): React.CSSProperties => {
    const previewRatio = !isFragment || cropMode === "sync" ? spanCols / spanRows : 1
    const aspectRatio = photo.width / photo.height
    let width: string, height: string

    if (aspectRatio > previewRatio) {
      height = "100%"
      width = `${100 * aspectRatio / previewRatio}%`
    } else {
      width = "100%"
      height = `${100 * previewRatio / aspectRatio}%`
    }

    const renderSpanCols = !isFragment || cropMode === "sync" ? spanCols : 1
    const renderSpanRows = !isFragment || cropMode === "sync" ? spanRows : 1
    const renderTileCol = !isFragment || cropMode === "sync" ? (cell.tileInfo?.tileCol || 0) : 0
    const renderTileRow = !isFragment || cropMode === "sync" ? (cell.tileInfo?.tileRow || 0) : 0

    const anchorX = (renderSpanCols / 2 - renderTileCol) * 100
    const anchorY = (renderSpanRows / 2 - renderTileRow) * 100

    const translateX = -50 + offset.x * 100
    const translateY = -50 + offset.y * 100

    return {
      position: "absolute",
      width,
      height,
      left: `${anchorX}%`,
      top: `${anchorY}%`,
      transform: `translate(${translateX}%, ${translateY}%) scale(${zoom})`,
      transformOrigin: "center center",
      objectFit: "cover",
    }
  }

  const containerStyle = {
    aspectRatio: !isFragment || cropMode === "sync" ? `${spanCols} / ${spanRows}` : "1 / 1",
    width: "100%",
  }

  const row = Math.floor(cellIndex / gridSize) + 1
  const col = (cellIndex % gridSize) + 1

  return (
    <div className="flex h-full flex-col bg-white border-l border-zinc-200 z-10 w-80">
      <div className="p-4 border-b border-zinc-200 flex items-center justify-between">
        <h2 className="text-[11px] font-bold uppercase tracking-widest text-zinc-500">
          クロップ編集 ({row}-{col})
        </h2>
        <button className="text-rose-700 text-xs font-bold tracking-wider hover:text-rose-800 transition-colors uppercase" onClick={onClose}>
          完了
        </button>
      </div>

      <div className="flex-1 p-6 space-y-8 overflow-y-auto">
        {isFragment && (
          <div>
            <ToggleGroup
              type="single"
              value={cropMode}
              onValueChange={(v: string | string[]) => {
                const val = Array.isArray(v) ? v[0] : v
                if (val === "sync" || val === "independent") setCropMode(val)
              }}
              className="justify-start inline-flex bg-zinc-100 p-1 rounded-sm mb-2"
            >
              <ToggleGroupItem value="sync" className="text-[10px] h-7 px-3 data-[state=on]:bg-white data-[state=on]:shadow-sm data-[state=on]:text-zinc-900 data-[state=on]:font-bold text-zinc-500 rounded-none">
                <Link className="h-3 w-3 mr-1.5" />
                グループ同期
              </ToggleGroupItem>
              <ToggleGroupItem value="independent" className="text-[10px] h-7 px-3 data-[state=on]:bg-white data-[state=on]:shadow-sm data-[state=on]:text-zinc-900 data-[state=on]:font-bold text-zinc-500 rounded-none">
                <Unlink className="h-3 w-3 mr-1.5" />
                独立編集
              </ToggleGroupItem>
            </ToggleGroup>
            <p className="text-[10px] text-zinc-500">
              {cropMode === "sync"
                ? "このセルを動かすと、連結しているすべてのタイルの位置が同期して動きます。"
                : "このセルのみ独立して位置やズームを調整します（元の位置から切り離されます）。"}
            </p>
          </div>
        )}

        {/* Crop Preview */}
        <div
          ref={containerRef}
          className="w-full rounded-sm overflow-hidden border border-zinc-200 shadow-sm relative bg-zinc-50 cursor-move touch-none"
          style={containerStyle}
          onMouseDown={handleMouseDown}
          onTouchStart={handleTouchStart}
        >
          <img src={photo.dataUrl} alt="" style={getImageStyle()} draggable={false} />

          {/* 三分割法グリッドオーバーレイ */}
          {showGrid ? (
            <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 pointer-events-none">
              <div className="border-r border-b border-white/50"></div>
              <div className="border-r border-b border-white/50"></div>
              <div className="border-b border-white/50"></div>
              <div className="border-r border-b border-white/50"></div>
              <div className="border-r border-b border-white/50"></div>
              <div className="border-b border-white/50"></div>
              <div className="border-r border-white/50"></div>
              <div className="border-r border-white/50"></div>
              <div></div>
            </div>
          ) : (
            <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 pointer-events-none">
              <div className="border-r border-b border-white/20"></div>
              <div className="border-r border-b border-white/20"></div>
              <div className="border-b border-white/20"></div>
              <div className="border-r border-b border-white/20"></div>
              <div className="border-r border-b border-white/20"></div>
              <div className="border-b border-white/20"></div>
              <div className="border-r border-white/20"></div>
              <div className="border-r border-white/20"></div>
              <div></div>
            </div>
          )}
        </div>

        {/* Controls */}
        <div className="space-y-6">
          <div className="space-y-3">
            <div className="flex justify-between items-center">
              <label className="text-[11px] font-bold uppercase tracking-widest text-zinc-600 flex items-center gap-1.5">
                <ZoomIn className="h-3.5 w-3.5 text-zinc-400" />
                ズーム
              </label>
              <span className="text-[11px] font-mono text-zinc-500">{zoom.toFixed(2)}x</span>
            </div>
            <Slider
              value={[zoom]}
              onValueChange={(v) => setZoom(Array.isArray(v) ? v[0] : v as any)}
              min={1}
              max={3}
              step={0.01}
              className="[&_[role=slider]]:h-3.5 [&_[role=slider]]:w-3.5 [&_[role=slider]]:rounded-none [&_[role=slider]]:bg-rose-700 [&_[role=slider]]:border-rose-700 [&_.bg-primary]:bg-rose-200 [&_.bg-secondary]:bg-zinc-200"
            />
          </div>

          <div className="pt-4 border-t border-zinc-200">
            <div className="flex gap-2 p-3 bg-zinc-100 text-zinc-600 rounded-sm border border-zinc-200">
              <Move className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span className="text-[11px] font-medium leading-relaxed">プレビューをドラッグして位置を調整できます</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── ミニマップタイルコンポーネント（N×N および Panorama 対応） ────────────────────────────
function MiniMapTile({
  photo,
  tileRow,
  tileCol,
  spanRows,
  spanCols,
}: {
  photo: PhotoItem
  tileRow: number
  tileCol: number
  spanRows: number
  spanCols: number
}) {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none">
      <img
        src={photo.dataUrl}
        className="absolute max-w-none"
        style={{
          width: `${spanCols * 100}%`,
          height: `${spanRows * 100}%`,
          left: `${-tileCol * 100}%`,
          top: `${-tileRow * 100}%`,
          objectFit: "cover",
        }}
        draggable={false}
      />
    </div>
  )
}

// ── Mode B: 配置設定 ──────────────────────────────────────────────────────
function PlacementMode({
  photo,
  gridSize,
  onApply,
  onClose,
}: {
  photo: PhotoItem
  gridSize: number
  onApply: (photoId: string, style: PlacementStyle, selectedCells: number[]) => void
  onClose: () => void
}) {
  const [style, setStyle] = useState<PlacementStyle>("single")
  const [selectedCells, setSelectedCells] = useState<number[]>([])
  const totalCells = gridSize * gridSize

  const toggleCell = (index: number) => {
    if (style === "single") {
      setSelectedCells([index])
    } else {
      setSelectedCells((prev) =>
        prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]
      )
    }
  }

  const handleApply = () => {
    if (selectedCells.length > 0) {
      onApply(photo.id, style, selectedCells)
      onClose()
    }
  }

  // Calculate Panorama bounds
  let minRow = gridSize, maxRow = -1, minCol = gridSize, maxCol = -1;
  if (style === "panorama" && selectedCells.length > 0) {
    selectedCells.forEach(idx => {
      const r = Math.floor(idx / gridSize);
      const c = idx % gridSize;
      if (r < minRow) minRow = r;
      if (r > maxRow) maxRow = r;
      if (c < minCol) minCol = c;
      if (c > maxCol) maxCol = c;
    });
  }
  const panSpanRows = maxRow >= 0 ? maxRow - minRow + 1 : gridSize;
  const panSpanCols = maxCol >= 0 ? maxCol - minCol + 1 : gridSize;

  // ミニマップのセルサイズ: gridSize が大きいほど小さく
  const miniMapMaxPx = 250
  const cellPx = Math.floor(miniMapMaxPx / gridSize)

  return (
    <div className="flex h-full flex-col bg-white border-l border-zinc-200 z-10 w-80">
      <div className="p-4 border-b border-zinc-200 flex items-center justify-between">
        <h2 className="text-[11px] font-bold uppercase tracking-widest text-zinc-500">配置設定</h2>
        <button className="text-zinc-400 hover:text-zinc-600 tracking-wider text-[10px] uppercase font-bold transition-colors" onClick={onClose}>
          キャンセル
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-8">
        {/* 写真プレビュー */}
        <div className="aspect-square w-full overflow-hidden rounded-sm bg-zinc-100 shadow-sm border border-zinc-200">
          <img src={photo.dataUrl} alt="" className="h-full w-full object-cover" />
        </div>

        {/* 配置スタイル選択 */}
        <div className="space-y-3">
          <label className="text-[11px] font-bold uppercase tracking-widest text-zinc-600">
            配置スタイル
          </label>
          <ToggleGroup
            type="single"
            value={style}
            onValueChange={(v) => {
              if (v) {
                const newValue = typeof v === 'string' ? v : v[0]
                if (newValue) {
                  setStyle(newValue as PlacementStyle)
                  setSelectedCells([])
                }
              }
            }}
            className="justify-start inline-flex bg-zinc-100 p-1 rounded-sm"
          >
            <ToggleGroupItem value="single" aria-label="1セル (全体)" className="text-[10px] h-7 px-3 data-[state=on]:bg-white data-[state=on]:shadow-sm data-[state=on]:text-zinc-900 data-[state=on]:font-bold text-zinc-500 rounded-none">
              1セル (全体)
            </ToggleGroupItem>
            <ToggleGroupItem value="fragmented" aria-label="分割" className="text-[10px] h-7 px-3 data-[state=on]:bg-white data-[state=on]:shadow-sm data-[state=on]:text-zinc-900 data-[state=on]:font-bold text-zinc-500 rounded-none">
              分割 ({gridSize}×{gridSize})
            </ToggleGroupItem>
            <ToggleGroupItem value="panorama" aria-label="パノラマ" className="text-[10px] h-7 px-3 data-[state=on]:bg-white data-[state=on]:shadow-sm data-[state=on]:text-zinc-900 data-[state=on]:font-bold text-zinc-500 rounded-none">
              パノラマ (Span)
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        {/* ミニマップ（N×N グリッド） */}
        <div className="space-y-3">
          <label className="text-[11px] font-bold uppercase tracking-widest text-zinc-600">
            {style === "single"
              ? "配置先のセルを選択"
              : `配置するタイルを選択`}
          </label>
          <div className="flex justify-center bg-zinc-50 border border-zinc-200 rounded-sm p-4">
            <div
              className="inline-grid bg-zinc-200 border border-zinc-300"
              style={{
                gridTemplateColumns: `repeat(${gridSize}, ${cellPx}px)`,
                gridTemplateRows: `repeat(${gridSize}, ${cellPx}px)`,
                gap: "1px",
              }}
            >
              {Array.from({ length: totalCells }).map((_, index) => {
                const isSelected = selectedCells.includes(index)
                const row = Math.floor(index / gridSize)
                const col = index % gridSize

                let renderTileRow = row
                let renderTileCol = col
                let renderSpanRows = gridSize
                let renderSpanCols = gridSize

                if (style === "panorama") {
                  renderTileRow = row - minRow
                  renderTileCol = col - minCol
                  renderSpanRows = panSpanRows
                  renderSpanCols = panSpanCols
                }

                const showTile = style === "fragmented" || (style === "panorama" && isSelected)

                return (
                  <button
                    key={index}
                    onClick={() => toggleCell(index)}
                    className={`relative overflow-hidden transition-all bg-white hover:bg-zinc-50 cursor-pointer ${
                      isSelected ? "ring-2 ring-rose-700 ring-inset z-10" : ""
                    }`}
                    style={{ width: cellPx, height: cellPx }}
                  >
                    {/* Fragmented/Panorama モード: タイルプレビュー */}
                    {showTile && (
                      <div
                        className="absolute inset-0 pointer-events-none"
                        style={{ opacity: isSelected ? 1 : (style === "fragmented" ? 0.4 : 0) }}
                      >
                        <MiniMapTile
                          photo={photo}
                          tileRow={renderTileRow}
                          tileCol={renderTileCol}
                          spanRows={renderSpanRows}
                          spanCols={renderSpanCols}
                        />
                      </div>
                    )}

                    {/* 選択インジケーター */}
                    {isSelected && (
                      <div className="absolute inset-0 flex items-center justify-center bg-zinc-900/10">
                        <Check
                          className="text-zinc-900 drop-shadow-sm"
                          style={{
                            width: Math.max(10, cellPx * 0.4),
                            height: Math.max(10, cellPx * 0.4),
                          }}
                        />
                      </div>
                    )}

                    {/* Single モード: 空セル表示 */}
                    {style === "single" && !isSelected && (
                      <div className="absolute inset-0 bg-transparent" />
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* 適用ボタン */}
        <div className="pt-2">
          <button
            onClick={handleApply}
            disabled={selectedCells.length === 0}
            className="w-full py-2.5 bg-rose-700 text-white rounded-none border border-rose-800 text-xs font-bold tracking-widest uppercase hover:bg-rose-800 transition-colors disabled:opacity-50 disabled:bg-zinc-200 disabled:border-zinc-300 disabled:text-zinc-400"
          >
            適用 ({selectedCells.length} CELLS)
          </button>
        </div>
      </div>
    </div>
  )
}
