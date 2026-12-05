"use client";

import { useRef, useState, type DragEvent } from "react";
import { MAX_FILE_MB, MAX_FILES } from "@/lib/uploadLimits";

const isPdf = (file: File) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
const sameFile = (a: File, b: File) => a.name === b.name && a.size === b.size;

export default function UploadForm({
  onSubmit,
  loading,
}: {
  onSubmit: (files: File[], companyName: string) => void;
  loading: boolean;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [companyName, setCompanyName] = useState("");
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function addFiles(added: FileList | null) {
    if (!added) return;
    const pdfs = Array.from(added).filter(isPdf);
    setFiles((current) => [...current, ...pdfs.filter((f) => !current.some((c) => sameFile(c, f)))].slice(0, MAX_FILES));
  }

  function handleDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    addFiles(event.dataTransfer.files);
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-3">
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`flex flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-9 text-center transition-colors focus-visible:border-accent focus-visible:outline-none ${
          dragging ? "border-accent bg-accent-soft" : "border-line-strong bg-surface hover:border-accent"
        }`}
      >
        <svg className="size-7 text-faint" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 16V4m0 0L7 9m5-5 5 5M5 16v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2" />
        </svg>
        <span className="text-sm font-medium">Släpp årsredovisningar här, eller klicka för att välja</span>
        <span className="text-xs text-faint">
          PDF, flera år åt gången. Högst {MAX_FILES} filer och {MAX_FILE_MB} MB per fil.
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          addFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {files.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {files.map((file) => (
            <li key={`${file.name}-${file.size}`} className="flex items-center justify-between rounded-lg border bg-surface px-3 py-2 text-sm">
              <span className="truncate">{file.name}</span>
              <button
                type="button"
                onClick={() => setFiles((current) => current.filter((f) => !sameFile(f, file)))}
                className="ml-3 shrink-0 text-faint transition-colors hover:text-negative"
                aria-label={`Ta bort ${file.name}`}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}

      <label htmlFor="company-name" className="sr-only">
        Bolagsnamn
      </label>
      <input
        id="company-name"
        type="text"
        value={companyName}
        onChange={(e) => setCompanyName(e.target.value)}
        placeholder="Bolagsnamn (valfritt, annars läses det ur rapporterna)"
        className="rounded-lg border border-line-strong bg-surface px-4 py-2.5 text-sm outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent-soft"
      />

      <button
        type="button"
        onClick={() => onSubmit(files, companyName.trim())}
        disabled={loading || !files.length}
        className="rounded-lg bg-accent px-5 py-3 font-medium text-white transition-colors hover:bg-accent-strong disabled:opacity-50 dark:text-canvas"
      >
        {loading ? "Läser rapporterna…" : files.length ? `Värdera utifrån ${files.length} dokument` : "Värdera"}
      </button>
      <p className="text-center text-xs text-faint">Fungerar för både börsnoterade och privata bolag.</p>
    </div>
  );
}
