"use client"

import type React from "react"
import { useRef, useState, useEffect } from "react"
import { Plus } from "lucide-react"
import type { PhotoItem } from "@/lib/types"

interface PhotoLibraryProps {
  photos: PhotoItem[]
  selectedPhotoId: string | null
  onAddPhotos: (files: FileList) => void
  onSelectPhoto: (photoId: string) => void
}

export function PhotoLibrary({
  photos,
  selectedPhotoId,
  onAddPhotos,
  onSelectPhoto,
}: PhotoLibraryProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (errorMsg) {
      const timer = setTimeout(() => setErrorMsg(null), 5000)
      return () => clearTimeout(timer)
    }
  }, [errorMsg])

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const validFiles = (Array.from(e.target.files) as File[]).filter((file) => {
        if (file.size > 10 * 1024 * 1024) {
          setErrorMsg(`「${file.name}」は10MBを超えているため追加できません。`)
          return false
        }
        return true
      })
      
      if (validFiles.length > 0) {
        const dt = new DataTransfer()
        validFiles.forEach(f => dt.items.add(f))
        onAddPhotos(dt.files)
      }
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = ""
    }
  }

  return (
    <div className="flex h-full flex-col bg-white border-r border-zinc-200">
      <div className="p-4 border-b border-zinc-200">
        <h2 className="text-[11px] font-bold uppercase tracking-widest text-zinc-500">ライブラリ</h2>
      </div>
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        <div>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="w-full flex items-center justify-center py-2 px-3 bg-zinc-50 border border-dashed border-zinc-300 rounded-sm text-xs text-zinc-600 hover:bg-zinc-100 hover:border-zinc-400 transition-colors shadow-none uppercase font-medium tracking-wide"
          >
            <Plus className="mr-2 h-4 w-4" />
            画像をアップロード
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*"
            className="hidden"
            onChange={handleFileChange}
          />
          {errorMsg && (
            <p className="text-[10px] text-rose-600 mt-2 font-medium px-1 leading-snug">
              {errorMsg}
            </p>
          )}
          <p className="text-[10px] text-zinc-400 mt-2 leading-relaxed px-1">
            写真は外部送信されません。編集と書き出しはこのブラウザ内で完結します。
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {photos.map((photo) => (
            <button
              key={photo.id}
              onClick={() => onSelectPhoto(photo.id)}
              className={`relative aspect-square overflow-hidden rounded-none bg-zinc-200 transition-all ${
                selectedPhotoId === photo.id
                  ? "ring-2 ring-rose-700 opacity-100"
                  : "opacity-80 hover:opacity-100 ring-2 ring-transparent"
              }`}
            >
              <img
                src={photo.dataUrl}
                alt=""
                className="h-full w-full object-cover"
                draggable={false}
              />
            </button>
          ))}
          {photos.length === 0 && (
            <div className="col-span-2 text-center py-8 text-[11px] text-zinc-400">
               写真はありません
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
