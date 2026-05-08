"use client"

import type React from "react"
import { useState, useRef, useCallback } from "react"
import { ImageIcon, Download, FileArchive, X, Eraser, HelpCircle, User } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { Label } from "@/components/ui/label"
import type { PhotoItem, GridCell } from "@/lib/types"
import { GRID_SIZE_MIN, GRID_SIZE_MAX } from "@/lib/types"
import JSZip from "jszip"

interface MainGridProps {
  grid: GridCell[]
  gridSize: number
  photos: PhotoItem[]
  selectedCellIndex: number | null
  onCellClick: (index: number) => void
  onSwapCells: (fromIndex: number, toIndex: number) => void
  onDeleteCell: (index: number) => void
  onClearGrid: () => void
  onGridSizeChange: (size: number) => void
}

export function MainGrid({
  grid,
  gridSize,
  photos,
  selectedCellIndex,
  onCellClick,
  onSwapCells,
  onDeleteCell,
  onClearGrid,
  onGridSizeChange,
}: MainGridProps) {
  // タイル解像度: 1638〜2000px、デフォルト2000px
  const [tileResolution, setTileResolution] = useState(2000)
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null)
  const [isExporting, setIsExporting] = useState(false)
  const [maxFileSize, setMaxFileSize] = useState<number | "Auto">("Auto")
  const [showExportHelp, setShowExportHelp] = useState(false)
  const [isAboutOpen, setIsAboutOpen] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const getPhotoForCell = (cell: GridCell): PhotoItem | null => {
    if (cell.tileInfo) {
      return photos.find((p) => p.id === cell.tileInfo!.sourcePhotoId) || null
    }
    if (cell.photoId) {
      return photos.find((p) => p.id === cell.photoId) || null
    }
    return null
  }

  // ── 1セルを高解像度 Canvas に描画 ────────────────────────────────────
  const renderCellToCanvas = useCallback(
    async (cell: GridCell, photo: PhotoItem, size: number): Promise<HTMLCanvasElement> => {
      const canvas = document.createElement("canvas")
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext("2d")!

      const img = new Image()
      img.crossOrigin = "anonymous"
      await new Promise<void>((resolve) => {
        img.onload = () => resolve()
        img.src = photo.dataUrl
      })

      if (cell.tileInfo) {
        // ── Fragmented / Panorama タイル ──────────────────────────────────────────
        const spanRows = cell.tileInfo.spanRows || cell.tileInfo.gridSize
        const spanCols = cell.tileInfo.spanCols || cell.tileInfo.gridSize
        const { tileRow, tileCol } = cell.tileInfo
        const { offsetX, offsetY, zoom } = cell.cropInfo

        const containerW = spanCols * size
        const containerH = spanRows * size
        
        const imgRatio = img.width / img.height
        const containerRatio = containerW / containerH

        let baseScale: number
        if (imgRatio > containerRatio) {
            baseScale = containerH / img.height
        } else {
            baseScale = containerW / img.width
        }

        const unzoomedW = img.width * baseScale
        const unzoomedH = img.height * baseScale
        const scaledW = unzoomedW * zoom
        const scaledH = unzoomedH * zoom

        const dx = offsetX * unzoomedW
        const dy = offsetY * unzoomedH

        const cx = containerW / 2 + dx
        const cy = containerH / 2 + dy

        const imgX = cx - scaledW / 2
        const imgY = cy - scaledH / 2

        const tileX = tileCol * size
        const tileY = tileRow * size

        const localX = tileX - imgX
        const localY = tileY - imgY

        const sx = localX / (baseScale * zoom)
        const sy = localY / (baseScale * zoom)
        const sWidth = size / (baseScale * zoom)
        const sHeight = size / (baseScale * zoom)

        ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, size, size)
      } else {
        // ── Single cell with crop (Mode A) ────────────────────────────
        const { offsetX, offsetY, zoom } = cell.cropInfo
        const minDim = Math.min(img.width, img.height)
        // ズーム後のクロップサイズ（元画像ピクセル）
        const cropSize = minDim / zoom

        // オフセット上限（画像がはみ出さないよう制約）
        const maxOffset = (minDim - cropSize) / 2

        // offsetX/Y は container の割合として保存されているので minDim を掛ける
        const rawDx = offsetX * minDim
        const rawDy = offsetY * minDim
        const clampedDx = Math.max(-maxOffset, Math.min(maxOffset, rawDx))
        const clampedDy = Math.max(-maxOffset, Math.min(maxOffset, rawDy))

        const sx = (img.width  - cropSize) / 2 + clampedDx
        const sy = (img.height - cropSize) / 2 + clampedDy

        ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, size, size)
      }

      return canvas
    },
    []
  )

  // ── JPEG エクスポート（全セルを合成した1枚） ─────────────────────────
  const exportJPEG = useCallback(async () => {
    setIsExporting(true)
    try {
      const cellSize = tileResolution
      const totalSize = cellSize * gridSize
      const finalCanvas = document.createElement("canvas")
      finalCanvas.width = totalSize
      finalCanvas.height = totalSize
      const ctx = finalCanvas.getContext("2d")!
      ctx.fillStyle = "#ffffff"
      ctx.fillRect(0, 0, totalSize, totalSize)

      for (let i = 0; i < gridSize * gridSize; i++) {
        const cell = grid[i]
        const photo = getPhotoForCell(cell)
        if (photo) {
          const cellCanvas = await renderCellToCanvas(cell, photo, cellSize)
          const row = Math.floor(i / gridSize)
          const col = i % gridSize
          ctx.drawImage(cellCanvas, col * cellSize, row * cellSize)
        }
      }

      const link = document.createElement("a")
      link.download = `photo-layout-${gridSize}x${gridSize}-${Date.now()}.jpg`
      link.href = finalCanvas.toDataURL("image/jpeg", 0.95)
      link.click()
    } finally {
      setIsExporting(false)
    }
  }, [grid, gridSize, photos, tileResolution, renderCellToCanvas])

  // ── ZIP エクスポート（各セルを個別 tile_NN.jpg として保存） ──────────
  const exportZIP = useCallback(async () => {
    setIsExporting(true)
    try {
      const zip = new JSZip()
      const cellSize = tileResolution
      let tileNumber = 1

      for (let i = 0; i < gridSize * gridSize; i++) {
        const cell = grid[i]
        const photo = getPhotoForCell(cell)
        if (photo) {
          const cellCanvas = await renderCellToCanvas(cell, photo, cellSize)
          
          let base64 = ""
          if (maxFileSize !== "Auto") {
              let minQ = 0.05
              let maxQ = 1.0
              let bestB64 = ""
              const targetBytes = maxFileSize * 1024 * 1024
              
              // Binary search to find highest quality < target max size
              for (let iter = 0; iter < 8; iter++) {
                  const q = iter === 0 ? 1.0 : (minQ + maxQ) / 2
                  const dataUrl = cellCanvas.toDataURL("image/jpeg", q)
                  const b64 = dataUrl.split(",")[1]
                  const bytes = (b64.length * 3) / 4

                  if (bytes <= targetBytes) {
                      bestB64 = b64
                      if (q === 1.0) {
                          break
                      }
                      minQ = q
                  } else {
                      maxQ = q
                  }
              }
              if (!bestB64) {
                 bestB64 = cellCanvas.toDataURL("image/jpeg", 0.05).split(",")[1]
              }
              base64 = bestB64
          } else {
              const dataUrl = cellCanvas.toDataURL("image/jpeg", 0.95)
              base64 = dataUrl.split(",")[1]
          }

          // tile_01.jpg, tile_02.jpg ... tile_NN.jpg
          const fileName = `tile_${String(tileNumber).padStart(2, "0")}.jpg`
          zip.file(fileName, base64, { base64: true })
        }
        tileNumber++
      }

      const blob = await zip.generateAsync({ type: "blob" })
      const link = document.createElement("a")
      link.download = `photo-layout-${gridSize}x${gridSize}-${Date.now()}.zip`
      link.href = URL.createObjectURL(blob)
      link.click()
      URL.revokeObjectURL(link.href)
    } finally {
      setIsExporting(false)
    }
  }, [grid, gridSize, photos, tileResolution, renderCellToCanvas, maxFileSize])

  // ── ドラッグ&ドロップ ─────────────────────────────────────────────────
  const handleDragStart = (index: number) => {
    const cell = grid[index]
    if (cell.photoId || cell.tileInfo) setDraggedIndex(index)
  }
  const handleDragOver = (e: React.DragEvent) => { e.preventDefault() }
  const handleDrop = (targetIndex: number) => {
    if (draggedIndex !== null && draggedIndex !== targetIndex) {
      onSwapCells(draggedIndex, targetIndex)
    }
    setDraggedIndex(null)
  }
  const handleDragEnd = () => { setDraggedIndex(null) }

  return (
    <div className="flex h-full flex-col bg-zinc-50">
      {/* ── グリッドサイズセレクター & ボタン(Sleek Header) ── */}
      <div className="h-auto min-h-14 bg-white border-b border-zinc-200 flex flex-col sm:flex-row items-center justify-between px-4 sm:px-6 py-2 sm:py-0 flex-shrink-0 gap-3 sm:gap-0 z-10 w-full">
        <div className="flex items-center gap-2 sm:gap-3 w-full sm:w-auto scrollbar-hide overflow-x-auto pb-1 sm:pb-0">
          <span className="text-[11px] font-bold tracking-widest uppercase text-zinc-400 whitespace-nowrap">
            グリッドサイズ:
          </span>
          <div className="flex gap-1">
            {Array.from(
              { length: GRID_SIZE_MAX - GRID_SIZE_MIN + 1 },
              (_, i) => i + GRID_SIZE_MIN
            ).map((n) => (
              <button
                key={n}
                onClick={() => onGridSizeChange(n)}
                className={`px-2 sm:px-3 py-1 text-[11px] rounded-sm font-medium transition-all ${
                  gridSize === n
                    ? "bg-zinc-900 text-white shadow-sm"
                    : "bg-white border border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                }`}
              >
                {n}×{n}
              </button>
            ))}
          </div>
        </div>
        
        <div className="flex items-center gap-2 self-end sm:self-auto w-full sm:w-auto justify-end">
          <button onClick={onClearGrid} className="px-2 sm:px-3 py-1.5 text-[10px] sm:text-xs font-medium text-zinc-600 border border-zinc-200 rounded-sm bg-white hover:bg-zinc-50 transition-colors flex items-center shadow-none">
            <Eraser className="mr-1 h-3.5 w-3.5" />
            クリア
          </button>
        </div>
      </div>

      {/* ── メイングリッド ── */}
      <div className="flex-1 flex items-center justify-center p-4 md:p-12 bg-zinc-100 overflow-hidden relative">
        <div className="relative aspect-square w-full max-w-[600px] shadow-sm ring-1 ring-zinc-200/50">
          <div
            className="grid h-full w-full bg-white relative"
            style={{
              gridTemplateColumns: `repeat(${gridSize}, 1fr)`,
              gridTemplateRows: `repeat(${gridSize}, 1fr)`,
              gap: 0,
            }}
          >
            {grid.map((cell, index) => {
              const photo = getPhotoForCell(cell)
              const hasContent = photo !== null
              const isSelected = selectedCellIndex === index
              const isDragging = draggedIndex === index

              return (
                <div
                  key={cell.id}
                  draggable={hasContent}
                  onDragStart={() => handleDragStart(index)}
                  onDragOver={handleDragOver}
                  onDrop={() => handleDrop(index)}
                  onDragEnd={handleDragEnd}
                  onClick={() => onCellClick(index)}
                  className={`group relative border border-zinc-100 overflow-hidden cursor-pointer transition-all ${
                    isDragging ? "opacity-50" : ""
                  } ${
                    isSelected
                      ? "ring-2 ring-rose-700 ring-inset z-10"
                      : "hover:bg-zinc-50/50"
                  }`}
                  style={{ aspectRatio: "1 / 1" }}
                >
                  {hasContent ? (
                    <>
                      <CellImage cell={cell} photo={photo!} gridSize={gridSize} />
                      <button
                        className="absolute top-1 right-1 flex items-center justify-center h-5 w-5 bg-zinc-900 text-white rounded-none opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity z-20 hover:bg-rose-700 shadow-sm"
                        onClick={(e) => {
                          e.stopPropagation()
                          onDeleteCell(index)
                        }}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </>
                  ) : (
                    <div className="h-full w-full flex items-center justify-center bg-zinc-50">
                      <ImageIcon
                        className="text-zinc-200"
                        style={{
                          width: `${Math.max(12, 32 - (gridSize - 3) * 3)}px`,
                          height: `${Math.max(12, 32 - (gridSize - 3) * 3)}px`,
                        }}
                      />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* ── Footer: Export Settings ── */}
      <div className="px-4 sm:px-6 py-3 bg-white border-t border-zinc-200 flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-6 flex-shrink-0 z-10 w-full overflow-hidden">
        <div className="flex-1 flex flex-col">
          <div className="flex justify-between items-center mb-1 sm:mb-2 text-wrap">
            <span className="text-[10px] sm:text-xs text-zinc-400 font-bold uppercase tracking-widest flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
              書き出し設定
              <span className="inline-block px-1.5 py-0.5 bg-zinc-100 text-zinc-500 rounded-none text-[9px] w-fit tracking-wider">
                {grid.filter(c => c.photoId || c.tileInfo).length} / {gridSize * gridSize} CELLS FILLED
              </span>
            </span>
            <div className="flex items-center gap-2 sm:gap-4 shrink-0">
              <label className="flex items-center gap-1 sm:gap-1.5">
                <span className="text-[9px] sm:text-[10px] text-zinc-500 font-medium select-none whitespace-nowrap">最大:</span>
                <select 
                  value={maxFileSize}
                  onChange={(e) => setMaxFileSize(e.target.value === "Auto" ? "Auto" : Number(e.target.value))}
                  className="rounded-sm border border-zinc-200 text-[10px] sm:text-xs text-zinc-700 bg-white py-0.5 px-1 focus:ring-rose-700 focus:border-rose-700 outline-none"
                >
                  <option value="Auto">自動</option>
                  <option value="1">1MB</option>
                  <option value="2">2MB</option>
                  <option value="3">3MB</option>
                  <option value="4">4MB</option>
                  <option value="5">5MB</option>
                  <option value="6">6MB</option>
                  <option value="7">7MB</option>
                  <option value="8">8MB</option>
                  <option value="9">9MB</option>
                  <option value="10">10MB</option>
                </select>
              </label>
              <span className="text-[10px] sm:text-xs text-zinc-500 font-mono hidden sm:inline-block whitespace-nowrap">解像度: {tileResolution}px</span>
            </div>
          </div>
          <div className="flex items-center gap-3 w-full">
            <span className="text-[10px] sm:text-xs text-zinc-500 font-mono sm:hidden w-10 shrink-0">{tileResolution}px</span>
            <Slider
              value={[tileResolution]}
              onValueChange={(v) => setTileResolution(Array.isArray(v) ? v[0] : v as any)}
              min={1638}
              max={2000}
              step={1}
              className="flex-1 [&_[role=slider]]:h-3 [&_[role=slider]]:w-3 [&_[role=slider]]:rounded-none [&_[role=slider]]:bg-zinc-900 [&_[role=slider]]:border-zinc-900 [&_.bg-primary]:bg-zinc-800 [&_.bg-secondary]:bg-zinc-100 cursor-pointer"
            />
          </div>
        </div>
        <div className="flex flex-col gap-2 lg:border-l lg:pl-6 border-zinc-200 pt-2 lg:pt-0 shrink-0 w-full sm:w-auto relative">
          <div className="flex justify-end lg:justify-start pr-1 sm:pr-0 gap-3">
            <button 
              onClick={() => setIsAboutOpen(true)}
              className="text-[10px] font-bold text-rose-700 flex items-center gap-1 hover:text-rose-800 transition-colors tracking-wide"
            >
              <User className="w-3.5 h-3.5" />
              開発者について
            </button>
            <button 
              onClick={() => setShowExportHelp(!showExportHelp)}
              className="text-[10px] font-bold text-rose-700 flex items-center gap-1 hover:text-rose-800 transition-colors tracking-wide"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              書き出しについて
            </button>
          </div>
          {showExportHelp && (
            <>
              <div 
                className="fixed inset-0 bg-black/20 z-[9998] transition-opacity" 
                onClick={() => setShowExportHelp(false)} 
              />
              <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[90%] max-w-sm bg-white border border-zinc-200 shadow-2xl rounded-sm p-5 z-[9999] animate-in fade-in zoom-in-95 duration-200">
                <button 
                  onClick={() => setShowExportHelp(false)} 
                  className="absolute top-2 right-2 text-zinc-400 hover:text-zinc-600 transition-colors p-1.5 rounded-sm hover:bg-zinc-100"
                >
                  <X className="w-4 h-4" />
                </button>
                <div className="space-y-4 text-[11px] text-zinc-700 leading-relaxed pr-2 pt-1">
                  <div>
                    <p className="font-bold text-zinc-900 mb-1 flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-zinc-400" />
                      JPEG保存 <span className="text-[10px] text-zinc-500 font-medium tracking-wider">(ポスター方式)</span>
                    </p>
                    <p>全体を「1枚の画像」として書き出します。ブログやSNSで1枚として見せたい時に最適です。</p>
                  </div>
                  <div>
                    <p className="font-bold text-zinc-900 mb-1 flex items-center gap-1.5">
                      <FileArchive className="w-3.5 h-3.5 text-zinc-400" />
                      ZIP保存 <span className="text-[10px] text-zinc-500 font-medium tracking-wider">(パズル方式)</span>
                    </p>
                    <p>マス目ごとに「バラバラの画像」に切り分け、1つの箱（ZIP）にまとめて書き出します。Instagramのグリッド投稿（パノラマ）を完成させたい時に使います。</p>
                  </div>
                </div>
              </div>
            </>
          )}
          {isAboutOpen && (
            <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
              <div className="bg-white w-full max-w-md rounded-sm overflow-hidden flex flex-col max-h-[90vh] shadow-2xl relative animate-in fade-in zoom-in-95 duration-200">
                {/* Modal Header */}
                <div className="flex items-center justify-between p-4 border-b border-zinc-200 bg-zinc-50 shrink-0">
                  <h2 className="text-sm font-bold tracking-widest text-zinc-800 uppercase flex items-center gap-2">
                    <User className="w-4 h-4 text-rose-700" />
                    【開発者：おおたに。】
                  </h2>
                  <button 
                    onClick={() => setIsAboutOpen(false)}
                    className="text-zinc-400 hover:text-zinc-700 transition-colors p-1 rounded-sm hover:bg-zinc-200"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                {/* Modal Content */}
                <div className="p-6 overflow-y-auto text-[11px] sm:text-xs text-zinc-700 space-y-6 flex-1">
                  <div className="bg-zinc-50 p-4 border border-zinc-200 rounded-sm">
                    <p className="font-bold text-zinc-900 mb-2">「なぜ、あの風景写真は良いと言われるのか？」</p>
                    <p className="leading-relaxed">趣味で風景写真を撮影する傍ら、そんな疑問を論理的に紐解き、発信する『大谷的な写真思考術』を展開しています。ただシャッターを切るだけにとどまらず、「考えて、言葉にして、表現を深める」というプロセスを何よりも大切にしています。</p>
                  </div>
                  
                  <section>
                    <h3 className="font-bold text-zinc-900 mb-2 border-l-2 border-rose-700 pl-2">■ 開発のきっかけ</h3>
                    <p className="leading-relaxed">世の中には似たようなレイアウトツールは存在します。しかし、私自身が「東京カメラ部」の3×3フォトコンテストに応募しようとした際、作品の細部までこだわり抜き、自分の思考を100%形にできるほど納得のいくツールは見当たりませんでした。<br/><br/>「それなら、自分で作るしかない」。そうして生まれたのがこの『Photo Mandala Grid』です。せっかく最高のツールが完成したので、同じように写真と真摯に向き合うクリエイターの皆様にもぜひ活用してほしいという想いで公開しています。</p>
                  </section>
                  
                  <section>
                    <h3 className="font-bold text-zinc-900 mb-2 border-l-2 border-rose-700 pl-2">■ ユーザーの皆様へ</h3>
                    <p className="leading-relaxed">あなた自身が「最高だ」と信じる表現を、ぜひこのツールを介して世界へと広げていってください。</p>
                  </section>
                  
                  <section>
                    <h3 className="font-bold text-zinc-900 mb-2 border-l-2 border-rose-700 pl-2">■ Instagram</h3>
                    <p className="leading-relaxed mb-2">活動の発信や作品を投稿しています。ぜひフォローをお願いします。</p>
                    <ul className="space-y-1.5 list-disc list-inside text-zinc-600">
                      <li>
                        <a href="https://www.instagram.com/ohtani_tani25/?hl=ja" target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">
                          おおたに。 (@ohtani_tani25)
                        </a>
                      </li>
                      <li>
                        <a href="https://www.instagram.com/ohtani_photography/?hl=ja" target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">
                          大谷風景撮影隊 (@ohtani_photography)
                        </a>
                      </li>
                    </ul>
                  </section>
                </div>
              </div>
            </div>
          )}
          <div className="flex gap-2 justify-end items-center">
            <button onClick={exportJPEG} disabled={isExporting} className="flex-1 sm:flex-none px-4 py-2 text-[11px] sm:text-xs font-semibold tracking-wide text-white bg-rose-700 rounded-sm hover:bg-rose-800 transition-colors flex justify-center items-center shadow-none whitespace-nowrap shrink-0">
              <Download className="mr-1.5 h-3.5 w-3.5" />
              JPEG
            </button>
            <button onClick={exportZIP} disabled={isExporting} className="flex-1 sm:flex-none px-4 py-2 text-[11px] sm:text-xs font-semibold tracking-wide text-white bg-zinc-900 rounded-sm hover:bg-zinc-800 transition-colors flex justify-center items-center shadow-none whitespace-nowrap shrink-0">
              <FileArchive className="mr-1.5 h-3.5 w-3.5" />
              ZIP
            </button>
          </div>
        </div>
      </div>

      <canvas ref={canvasRef} className="hidden" />
    </div>
  )
}

// ── セル内画像表示コンポーネント ──────────────────────────────────────────
function CellImage({
  cell,
  photo,
  gridSize,
}: {
  cell: GridCell
  photo: PhotoItem
  gridSize: number
}) {
  if (cell.tileInfo) {
    const { tileRow, tileCol, spanRows = cell.tileInfo.gridSize, spanCols = cell.tileInfo.gridSize } = cell.tileInfo
    const { offsetX, offsetY, zoom } = cell.cropInfo

    const containerRatio = spanCols / spanRows
    const aspectRatio = photo.width / photo.height

    let width: string, height: string
    if (aspectRatio > containerRatio) {
      height = `${spanRows * 100}%`
      width = `${spanRows * 100 * aspectRatio}%`
    } else {
      width = `${spanCols * 100}%`
      height = `${spanCols * 100 / aspectRatio}%`
    }

    const anchorY = (spanRows / 2 - tileRow) * 100
    const anchorX = (spanCols / 2 - tileCol) * 100

    const translateX = -50 + offsetX * 100
    const translateY = -50 + offsetY * 100

    return (
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <img
          src={photo.dataUrl}
          className="absolute max-w-none"
          alt=""
          style={{
            width,
            height,
            left: `${anchorX}%`,
            top: `${anchorY}%`,
            transform: `translate(${translateX}%, ${translateY}%) scale(${zoom})`,
            transformOrigin: "center center",
            objectFit: "cover",
          }}
          draggable={false}
        />
      </div>
    )
  }

  // Single cell with crop: CSS transform (non-destructive)
  const { offsetX, offsetY, zoom } = cell.cropInfo
  const aspectRatio = photo.width / photo.height

  let width: string, height: string
  if (aspectRatio > 1) {
    height = "100%"
    width = `${100 * aspectRatio}%`
  } else {
    width = "100%"
    height = `${100 / aspectRatio}%`
  }

  const translateX = -50 + offsetX * 100
  const translateY = -50 + offsetY * 100

  return (
    <div className="absolute inset-0 overflow-hidden">
      <img
        src={photo.dataUrl}
        alt=""
        style={{
          position: "absolute",
          width,
          height,
          left: "50%",
          top: "50%",
          transform: `translate(${translateX}%, ${translateY}%) scale(${zoom})`,
          transformOrigin: "center center",
          objectFit: "cover",
        }}
        draggable={false}
      />
    </div>
  )
}
