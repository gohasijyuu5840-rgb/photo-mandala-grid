"use client"

import { useState, useCallback } from "react"
import { PhotoLibrary } from "./photo-library"
import { MainGrid } from "./main-grid"
import { ToolsPanel } from "./tools-panel"
import type { PhotoItem, GridCell, PanelMode, PlacementStyle } from "@/lib/types"
import { GRID_SIZE_DEFAULT } from "@/lib/types"
import { Info, X } from "lucide-react"

const generateId = () => Math.random().toString(36).substring(2, 9)

const createEmptyGrid = (n: number): GridCell[] =>
  Array.from({ length: n * n }, () => ({
    id: generateId(),
    photoId: null,
    cropInfo: { offsetX: 0, offsetY: 0, zoom: 1 },
  }))

export function PhotoLayoutCreator() {
  const [photos, setPhotos] = useState<PhotoItem[]>([])
  const [gridSize, setGridSize] = useState<number>(GRID_SIZE_DEFAULT)
  const [grid, setGrid] = useState<GridCell[]>(createEmptyGrid(GRID_SIZE_DEFAULT))
  const [selectedLibraryPhotoId, setSelectedLibraryPhotoId] = useState<string | null>(null)
  const [selectedCellIndex, setSelectedCellIndex] = useState<number | null>(null)
  const [panelMode, setPanelMode] = useState<PanelMode>("none")
  const [isInfoOpen, setIsInfoOpen] = useState(false)

  // ── グリッドサイズ変更：グリッドをリセット ──────────────────────────
  const handleGridSizeChange = useCallback((newSize: number) => {
    setGridSize(newSize)
    setGrid(createEmptyGrid(newSize))
    setPanelMode("none")
    setSelectedCellIndex(null)
    setSelectedLibraryPhotoId(null)
  }, [])

  // ── 写真追加 ──────────────────────────────────────────────────────────
  const handleAddPhotos = useCallback(async (files: FileList) => {
    const newPhotos: PhotoItem[] = []

    for (const file of Array.from(files)) {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as string)
        reader.readAsDataURL(file)
      })

      const dimensions = await new Promise<{ width: number; height: number }>(
        (resolve) => {
          const img = new Image()
          img.crossOrigin = "anonymous"
          img.onload = () => resolve({ width: img.width, height: img.height })
          img.src = dataUrl
        }
      )

      newPhotos.push({
        id: generateId(),
        file,
        dataUrl,
        width: dimensions.width,
        height: dimensions.height,
      })
    }

    setPhotos((prev) => [...prev, ...newPhotos])
  }, [])

  // ── ライブラリ写真選択 → 配置モード ──────────────────────────────────
  const handleSelectLibraryPhoto = useCallback((photoId: string) => {
    setSelectedLibraryPhotoId(photoId)
    setSelectedCellIndex(null)
    setPanelMode("placement")
  }, [])

  // ── グリッドセルクリック ──────────────────────────────────────────────
  const handleCellClick = useCallback(
    (index: number) => {
      const cell = grid[index]
      const hasContent = cell.photoId !== null || cell.tileInfo !== undefined

      if (hasContent) {
        setSelectedCellIndex(index)
        setSelectedLibraryPhotoId(null)
        setPanelMode("crop")
      } else {
        setSelectedCellIndex(index)
      }
    },
    [grid]
  )

  // ── セル入れ替え ──────────────────────────────────────────────────────
  const handleSwapCells = useCallback((fromIndex: number, toIndex: number) => {
    setGrid((prev) => {
      const newGrid = [...prev]
      const temp = newGrid[fromIndex]
      newGrid[fromIndex] = newGrid[toIndex]
      newGrid[toIndex] = temp
      return newGrid
    })
  }, [])

  // ── セル削除 ──────────────────────────────────────────────────────────
  const handleDeleteCell = useCallback((index: number) => {
    setGrid((prev) => {
      const newGrid = [...prev]
      newGrid[index] = {
        id: newGrid[index].id,
        photoId: null,
        tileInfo: undefined,
        cropInfo: { offsetX: 0, offsetY: 0, zoom: 1 },
      }
      return newGrid
    })
    if (selectedCellIndex === index) {
      setPanelMode("none")
      setSelectedCellIndex(null)
    }
  }, [selectedCellIndex])

  // ── グリッドクリア ────────────────────────────────────────────────────
  const handleClearGrid = useCallback(() => {
    setGrid(createEmptyGrid(gridSize))
    setPanelMode("none")
    setSelectedCellIndex(null)
  }, [gridSize])

  // ── クロップ更新 ──────────────────────────────────────────────────────
  const handleUpdateCropInfo = useCallback(
    (cropInfo: GridCell["cropInfo"], syncGroup?: boolean, sourcePhotoId?: string, cropMode?: "sync" | "independent") => {
      if (selectedCellIndex === null) return
      setGrid((prev) => {
        const newGrid = [...prev]

        if (syncGroup && sourcePhotoId) {
          return newGrid.map((cell) => {
            if (cell.tileInfo && cell.tileInfo.sourcePhotoId === sourcePhotoId) {
              return {
                ...cell,
                tileInfo: { ...cell.tileInfo, cropMode: "sync" },
                cropInfo: { ...cropInfo },
              }
            }
            return cell
          })
        } else {
          const targetCell = newGrid[selectedCellIndex]
          const updatedTileInfo = targetCell.tileInfo
            ? { ...targetCell.tileInfo, cropMode: cropMode || targetCell.tileInfo.cropMode }
            : undefined

          newGrid[selectedCellIndex] = {
            ...targetCell,
            cropInfo,
            ...(updatedTileInfo && { tileInfo: updatedTileInfo }),
          }
          return newGrid
        }
      })
    },
    [selectedCellIndex]
  )

  // ── 配置適用（N×N対応 / パノラマ対応） ───────────────────────────────────────────────
  const handleApplyPlacement = useCallback(
    (photoId: string, style: PlacementStyle, selectedCells: number[]) => {
      setGrid((prev) => {
        const newGrid = [...prev]

        if (style === "single") {
          const cellIndex = selectedCells[0]
          newGrid[cellIndex] = {
            id: newGrid[cellIndex].id,
            photoId,
            tileInfo: undefined,
            cropInfo: { offsetX: 0, offsetY: 0, zoom: 1 },
          }
        } else if (style === "fragmented") {
          selectedCells.forEach((cellIndex) => {
            const tileRow = Math.floor(cellIndex / gridSize)
            const tileCol = cellIndex % gridSize
            newGrid[cellIndex] = {
              id: newGrid[cellIndex].id,
              photoId: null,
              tileInfo: {
                sourcePhotoId: photoId,
                tileRow,
                tileCol,
                gridSize, 
                spanRows: gridSize,
                spanCols: gridSize,
              },
              cropInfo: { offsetX: 0, offsetY: 0, zoom: 1 },
            }
          })
        } else if (style === "panorama") {
          let minRow = gridSize, maxRow = -1, minCol = gridSize, maxCol = -1;
          selectedCells.forEach(idx => {
            const r = Math.floor(idx / gridSize);
            const c = idx % gridSize;
            if (r < minRow) minRow = r;
            if (r > maxRow) maxRow = r;
            if (c < minCol) minCol = c;
            if (c > maxCol) maxCol = c;
          });
          const spanRows = maxRow - minRow + 1;
          const spanCols = maxCol - minCol + 1;

          selectedCells.forEach((cellIndex) => {
            const r = Math.floor(cellIndex / gridSize);
            const c = cellIndex % gridSize;
            newGrid[cellIndex] = {
              id: newGrid[cellIndex].id,
              photoId: null,
              tileInfo: {
                sourcePhotoId: photoId,
                tileRow: r - minRow,
                tileCol: c - minCol,
                gridSize,
                spanRows,
                spanCols,
              },
              cropInfo: { offsetX: 0, offsetY: 0, zoom: 1 },
            }
          })
        }

        return newGrid
      })
    },
    [gridSize]
  )

  // ── パネルを閉じる ────────────────────────────────────────────────────
  const handleClosePanel = useCallback(() => {
    setPanelMode("none")
    setSelectedLibraryPhotoId(null)
    setSelectedCellIndex(null)
  }, [])

  // ── ヘルパー ──────────────────────────────────────────────────────────
  const getSelectedPhoto = (): PhotoItem | null => {
    if (selectedLibraryPhotoId) {
      return photos.find((p) => p.id === selectedLibraryPhotoId) || null
    }
    if (selectedCellIndex !== null) {
      const cell = grid[selectedCellIndex]
      if (cell.tileInfo) {
        return photos.find((p) => p.id === cell.tileInfo!.sourcePhotoId) || null
      }
      if (cell.photoId) {
        return photos.find((p) => p.id === cell.photoId) || null
      }
    }
    return null
  }

  const getSelectedCell = (): GridCell | null => {
    if (selectedCellIndex !== null) return grid[selectedCellIndex]
    return null
  }

  return (
    <div className="flex flex-col h-[100dvh] w-full bg-zinc-50 text-zinc-900 font-sans overflow-hidden relative">
      {/* ── グローバルヘッダー ── */}
      <header className="h-12 border-b border-zinc-200 bg-white flex items-center px-4 justify-between shrink-0 z-20">
        <h1 className="text-sm font-bold tracking-widest text-zinc-800 uppercase">Photo Mandala Grid</h1>
        <button 
          onClick={() => setIsInfoOpen(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-sm hover:bg-rose-100 transition-colors uppercase tracking-wider group focus:outline-none focus:ring-2 focus:ring-rose-700 focus:ring-offset-1"
        >
          <Info className="w-3.5 h-3.5 group-hover:animate-pulse" />
          使用前にお読みください。
        </button>
      </header>

      {/* ── コンテンツエリア ── */}
      <div className="flex flex-col md:flex-row flex-1 overflow-y-auto overflow-x-hidden md:overflow-hidden relative">
        {/* ── 中央カラム: メイングリッド (Mobile: Top, Desktop: Middle) ── */}
        <div className={`w-full flex-none md:flex-1 min-w-0 md:order-2 flex flex-col transition-all duration-300 md:h-full`}>
          <MainGrid
            grid={grid}
            gridSize={gridSize}
            photos={photos}
            selectedCellIndex={selectedCellIndex}
            onCellClick={handleCellClick}
            onSwapCells={handleSwapCells}
            onDeleteCell={handleDeleteCell}
            onClearGrid={handleClearGrid}
            onGridSizeChange={handleGridSizeChange}
          />
        </div>

        {/* ── 左カラム: フォトライブラリ (Mobile: Bottom, Desktop: Left) ── */}
        <div className={`w-full flex-none md:w-64 md:flex-shrink-0 bg-white border-t md:border-t-0 md:border-r border-zinc-200 z-10 md:order-1 transition-all duration-300 ${panelMode === 'none' ? 'h-[500px] md:h-full flex flex-col' : 'hidden md:flex md:h-full md:flex-col'}`}>
          <PhotoLibrary
            photos={photos}
            selectedPhotoId={selectedLibraryPhotoId}
            onAddPhotos={handleAddPhotos}
            onSelectPhoto={handleSelectLibraryPhoto}
          />
        </div>

        {/* ── 右カラム: ツールパネル (Mobile: Bottom, Desktop: Right) ── */}
        <div className={`w-full flex-none md:w-80 md:flex-shrink-0 bg-white border-t md:border-t-0 md:border-l border-zinc-200 md:order-3 transition-all duration-300 ${panelMode !== 'none' ? 'h-[500px] md:h-full flex flex-col' : 'hidden md:flex md:h-full md:flex-col'}`}>
          <ToolsPanel
            mode={panelMode}
            gridSize={gridSize}
            selectedPhoto={getSelectedPhoto()}
            selectedCell={getSelectedCell()}
            selectedCellIndex={selectedCellIndex}
            onUpdateCropInfo={handleUpdateCropInfo}
            onApplyPlacement={handleApplyPlacement}
            onClose={handleClosePanel}
          />
        </div>
      </div>

      {/* ── ガイドラインモーダル ── */}
      {isInfoOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-2xl rounded-sm shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-4 border-b border-zinc-200 bg-zinc-50 shrink-0">
              <h2 className="text-sm font-bold tracking-widest text-zinc-800 uppercase flex items-center gap-2">
                <Info className="w-4 h-4 text-rose-700" />
                ご利用上の注意事項
              </h2>
              <button 
                onClick={() => setIsInfoOpen(false)}
                className="text-zinc-400 hover:text-zinc-700 transition-colors p-1 rounded-sm hover:bg-zinc-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {/* Modal Content */}
            <div className="p-6 overflow-y-auto text-sm text-zinc-700 space-y-6 flex-1">
              <section>
                <h3 className="font-bold text-zinc-900 mb-2 border-l-2 border-rose-700 pl-2">1. 画像のプライバシーとセキュリティ</h3>
                <p className="leading-relaxed">本アプリはすべての画像処理をお使いの端末（ブラウザ）内で行います。アップロードした写真が外部のサーバーに送信されたり保存されたりすることは一切ありませんので、公開前の作品でも安心してご使用ください。</p>
              </section>
              <section>
                <h3 className="font-bold text-zinc-900 mb-2 border-l-2 border-rose-700 pl-2">2. 作業データの消失について</h3>
                <p className="leading-relaxed">ブラウザの「更新（リロード）」ボタンを押したり、タブを閉じたりすると、作業中のレイアウトはすべてリセットされてしまいます。こまめにJPEGやZIPで書き出し（保存）を行ってください。</p>
              </section>
              <section>
                <h3 className="font-bold text-zinc-900 mb-2 border-l-2 border-rose-700 pl-2">3. 推奨環境と端末の負荷</h3>
                <p className="leading-relaxed">高画質な画像の分割・書き出しを行うため、端末のメモリを多く消費します。スマートフォンや古いパソコンでは動作が重くなる可能性があります。快適な動作のため、PCでの作業を推奨します。</p>
              </section>
              <section>
                <h3 className="font-bold text-zinc-900 mb-2 border-l-2 border-rose-700 pl-2">4. ファイルサイズ指定による画質調整</h3>
                <p className="leading-relaxed">ファイルサイズを厳密に指定して書き出す場合、規定容量に収めるためにシステムが自動で画像の圧縮率を調整します。指定容量によっては元写真より画質が低下する場合がありますので、最終的な見え方は必ずご自身で確認してください。</p>
              </section>
              <section>
                <h3 className="font-bold text-zinc-900 mb-2 border-l-2 border-rose-700 pl-2">5. 著作権・肖像権について</h3>
                <p className="leading-relaxed">配置・書き出しを行う写真は、ご自身が著作権を持つもの、または適切な許諾を得たものをご使用ください。</p>
              </section>
            </div>
            {/* Modal Footer */}
            <div className="p-4 border-t border-zinc-200 bg-zinc-50 flex justify-end shrink-0">
              <button
                onClick={() => setIsInfoOpen(false)}
                className="px-6 py-2 bg-zinc-900 text-white text-xs font-bold tracking-widest uppercase rounded-sm hover:bg-zinc-800 transition-colors"
              >
                理解しました
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
