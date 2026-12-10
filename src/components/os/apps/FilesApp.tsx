"use client";

import React, { useId, useState } from "react";
import {
  FileText,
  Table,
  Presentation,
  Film,
  Search,
  Plus,
  ChevronLeft,
  ChevronRight,
  Save,
  Play,
} from "lucide-react";
import { CompanyWorkspace, LibraryFile } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";
import { AppHeader, AppPage, Badge, Card, EmptyState, IconTile, btn, inputClass, table, type Tone } from "../ui";

const FOLDERS: LibraryFile["folder"][] = ["Company", "Sales", "Marketing", "Engineering"];

const KIND_LABEL: Record<LibraryFile["kind"], string> = {
  document: "Document",
  csv: "Spreadsheet",
  slides: "Slides",
  video: "Video",
};

/** Status chips in spreadsheet previews: replies are good news, opens are in progress. */
function csvStatusTone(cell: string): Tone {
  if (cell === "Replied") return "success";
  if (cell.startsWith("Opened")) return "accent";
  return "neutral";
}

const looksLikeEmail = (cell: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cell);

export function FilesApp({ company }: { company: CompanyWorkspace }) {
  const { updateCompany } = useCofounderStore();
  const [activeFolder, setActiveFolder] = useState<LibraryFile["folder"] | "All">("All");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(company.files[0]?.id ?? null);
  const [slideIdx, setSlideIdx] = useState(0);
  const [editingDoc, setEditingDoc] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newFileName, setNewFileName] = useState("");
  const [newFolder, setNewFolder] = useState<LibraryFile["folder"]>("Company");
  const fieldId = useId();

  const filtered = company.files.filter((f) => {
    const folderMatch = activeFolder === "All" || f.folder === activeFolder;
    const q = search.toLowerCase();
    return folderMatch && (!q || f.name.toLowerCase().includes(q));
  });

  const activeFile = company.files.find((f) => f.id === selectedId) || filtered[0] || null;

  const handleCreateFile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFileName.trim()) return;
    const clean = newFileName.trim().endsWith(".md")
      ? newFileName.trim()
      : `${newFileName.trim()}.md`;
    const created: LibraryFile = {
      id: `fl-${Date.now()}`,
      name: clean,
      folder: newFolder,
      kind: "document",
      updatedAt: "Just now",
      body: `# ${clean.replace(/\.md$/, "")}\n\nNotes & specifications for ${company.name}.`,
    };
    updateCompany(company.id, (c) => ({
      ...c,
      files: [created, ...c.files],
    }));
    setSelectedId(created.id);
    setEditingDoc(created.body || "");
    setCreating(false);
    setNewFileName("");
    toast.success(`Created ${newFolder}/${clean}`);
  };

  const handleSaveDoc = () => {
    if (!activeFile || editingDoc === null) return;
    updateCompany(company.id, (c) => ({
      ...c,
      files: c.files.map((f) =>
        f.id === activeFile.id ? { ...f, body: editingDoc, updatedAt: "Just now" } : f
      ),
    }));
    setEditingDoc(null);
    toast.success(`Saved ${activeFile.name}`);
  };

  const selectFile = (id: string) => {
    setSelectedId(id);
    setSlideIdx(0);
    setEditingDoc(null);
  };

  const iconForKind = (kind: LibraryFile["kind"]) => {
    switch (kind) {
      case "csv":
        return <Table className="size-[15px]" />;
      case "slides":
        return <Presentation className="size-[15px]" />;
      case "video":
        return <Film className="size-[15px]" />;
      default:
        return <FileText className="size-[15px]" />;
    }
  };

  const folderChip = (
    key: string,
    label: string,
    count: number,
    pressed: boolean,
    onClick: () => void
  ) => (
    <button
      key={key}
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`inline-flex h-[34px] items-center gap-[7px] rounded-[9px] border px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cf-canvas)] ${
        pressed
          ? "border-[var(--cf-ink)] bg-[var(--cf-ink)] text-[var(--cf-on-ink)]"
          : "border-[var(--cf-border)] bg-[var(--cf-raised)] text-[var(--cf-text-80)] hover:border-[var(--cf-border-strong)] hover:text-[var(--cf-text)]"
      }`}
    >
      {label}
      <span className={`text-[12px] tabular-nums ${pressed ? "opacity-75" : "text-[var(--cf-text-50)]"}`}>
        {count}
      </span>
    </button>
  );

  return (
    <AppPage className="@container">
      <AppHeader
        title="Files"
        subtitle={`${company.files.length} files shared between you and your agent`}
        actions={
          <>
            <div className="relative w-[220px] max-w-full">
              <label htmlFor={`${fieldId}-search`} className="sr-only">
                Search files
              </label>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-[15px] -translate-y-1/2 text-[var(--cf-text-50)]"
              />
              <input
                id={`${fieldId}-search`}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search files"
                className="cf-input h-10 w-full rounded-[10px] pl-9 pr-3 text-[13.5px]"
              />
            </div>
            <button
              type="button"
              aria-expanded={creating}
              onClick={() => setCreating((v) => !v)}
              className={btn.primary}
            >
              <Plus className="size-[15px]" aria-hidden="true" />
              <span>New document</span>
            </button>
          </>
        }
      />

      <div role="group" aria-label="Folders" className="flex flex-wrap gap-1.5">
        {folderChip("All", "All files", company.files.length, activeFolder === "All", () => setActiveFolder("All"))}
        {FOLDERS.map((fld) =>
          folderChip(
            fld,
            fld,
            company.files.filter((f) => f.folder === fld).length,
            activeFolder === fld,
            () => setActiveFolder(fld)
          )
        )}
      </div>

      {creating && (
        <Card as="div" className="p-4">
          <form onSubmit={handleCreateFile} className="flex flex-wrap items-end gap-3">
            <div className="flex min-w-[200px] flex-[2_1_220px] flex-col gap-1.5">
              <label htmlFor={`${fieldId}-name`} className="text-[12.5px] font-medium text-[var(--cf-text-70)]">
                File name
              </label>
              <input
                id={`${fieldId}-name`}
                type="text"
                required
                value={newFileName}
                onChange={(e) => setNewFileName(e.target.value)}
                placeholder="filename.md"
                className={`${inputClass} font-mono-cf text-[13px]`}
              />
            </div>
            <div className="flex min-w-[140px] flex-[1_1_160px] flex-col gap-1.5">
              <label htmlFor={`${fieldId}-folder`} className="text-[12.5px] font-medium text-[var(--cf-text-70)]">
                Folder
              </label>
              <select
                id={`${fieldId}-folder`}
                value={newFolder}
                onChange={(e) => setNewFolder(e.target.value as LibraryFile["folder"])}
                className={inputClass}
              >
                {FOLDERS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className={btn.primary}>
              Create
            </button>
          </form>
        </Card>
      )}

      {/* File list */}
      <section aria-label={activeFolder === "All" ? "All files" : `${activeFolder} files`} className={table.wrap}>
        <table className={`${table.table} min-w-[560px]`}>
          <thead>
            <tr>
              <th scope="col" className={`${table.th} w-[48%]`}>Name</th>
              <th scope="col" className={`${table.th} w-[17%]`}>Folder</th>
              <th scope="col" className={`${table.th} w-[15%]`}>Type</th>
              <th scope="col" className={`${table.th} w-[20%]`}>Updated</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((f) => {
              const selected = activeFile?.id === f.id;
              const cell = `${table.td} ${selected ? "bg-[var(--cf-accent-soft)]" : ""}`;
              return (
                <tr
                  key={f.id}
                  onClick={() => selectFile(f.id)}
                  className={`${table.row} cursor-pointer [&:last-child>th]:border-b-0`}
                >
                  <th scope="row" className={`${cell} py-2 font-medium`}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => selectFile(f.id)}
                      className="flex w-full min-w-0 items-center gap-2.5 rounded-[6px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]"
                    >
                      <IconTile size={28} tone={selected ? "accent" : "neutral"}>
                        {iconForKind(f.kind)}
                      </IconTile>
                      <span
                        className={`truncate font-mono-cf text-[12.5px] text-[var(--cf-text)] ${
                          selected ? "font-semibold" : "font-medium"
                        }`}
                      >
                        {f.name}
                      </span>
                    </button>
                  </th>
                  <td className={cell}>{f.folder}</td>
                  <td className={`${cell} text-[var(--cf-text-50)]`}>{KIND_LABEL[f.kind]}</td>
                  <td className={`${cell} whitespace-nowrap text-[var(--cf-text-50)]`}>{f.updatedAt}</td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr className="[&>td]:border-b-0">
                <td colSpan={4} className={`${table.td} py-8 text-center text-[var(--cf-text-50)]`}>
                  {search ? `No files match "${search}".` : "No files in this folder yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      {/* File viewer / editor */}
      {activeFile ? (
        <Card aria-label={`Preview of ${activeFile.name}`} className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-b border-[var(--cf-border-subtle)] px-4 py-3">
            <IconTile size={32}>{iconForKind(activeFile.kind)}</IconTile>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <h2 className="m-0 truncate font-mono-cf text-[14px] font-medium text-[var(--cf-text)]">
                {activeFile.name}
              </h2>
              <span className="text-[12px] text-[var(--cf-text-50)]">
                {activeFile.folder} · {KIND_LABEL[activeFile.kind]} · {activeFile.updatedAt}
              </span>
            </div>
            {activeFile.kind === "document" &&
              (editingDoc !== null ? (
                <button type="button" onClick={handleSaveDoc} className={btn.primarySm}>
                  <Save className="size-3.5" aria-hidden="true" />
                  <span>Save</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingDoc(activeFile.body || "")}
                  className={btn.secondarySm}
                >
                  Edit Markdown
                </button>
              ))}
          </div>

          {/* Document viewer / editor */}
          {activeFile.kind === "document" && (
            <div className="p-4 sm:p-5">
              {editingDoc !== null ? (
                <textarea
                  aria-label={`Markdown for ${activeFile.name}`}
                  value={editingDoc}
                  onChange={(e) => setEditingDoc(e.target.value)}
                  className="cf-input cf-scroll min-h-[340px] w-full resize-y rounded-[10px] p-4 font-mono-cf text-[12.5px] leading-relaxed"
                />
              ) : (
                <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-[var(--cf-text-90)]">
                  {activeFile.body}
                </div>
              )}
            </div>
          )}

          {/* Spreadsheet viewer */}
          {activeFile.kind === "csv" && activeFile.csvRows && (
            <div className="cf-scroll overflow-x-auto">
              <table className={`${table.table} min-w-[560px]`}>
                <thead>
                  <tr>
                    {activeFile.csvRows[0]?.map((col, i) => (
                      <th key={i} scope="col" className={table.th}>
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {activeFile.csvRows.slice(1).map((row, rIdx) => (
                    <tr key={rIdx} className={`${table.row} [&:last-child>th]:border-b-0`}>
                      {row.map((cell, cIdx) => {
                        const content =
                          cIdx === 3 ? (
                            <Badge tone={csvStatusTone(cell)}>{cell}</Badge>
                          ) : looksLikeEmail(cell) ? (
                            <span className="font-mono-cf text-[12px]">{cell}</span>
                          ) : (
                            cell
                          );
                        return cIdx === 0 ? (
                          <th key={cIdx} scope="row" className={`${table.td} py-2.5 font-medium text-[var(--cf-text)]`}>
                            {content}
                          </th>
                        ) : (
                          <td key={cIdx} className={`${table.td} py-2.5`}>
                            {content}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Slide deck player */}
          {activeFile.kind === "slides" && activeFile.slides && (
            <div className="flex flex-col gap-4 p-4 sm:p-5">
              <div className="flex aspect-[16/9] flex-col justify-between gap-4 rounded-[12px] bg-[var(--cf-ink)] p-5 text-[var(--cf-on-ink)] sm:p-8">
                <span className="font-mono-cf text-[11px] uppercase tracking-[0.16em] opacity-75">
                  {activeFile.slides[slideIdx]?.eyebrow}
                </span>
                <div className="flex max-w-lg flex-col gap-2.5">
                  <h3 className="m-0 font-display text-[22px] font-semibold leading-tight tracking-[-0.02em] sm:text-[32px]">
                    {activeFile.slides[slideIdx]?.title}
                  </h3>
                  <p className="m-0 text-[14px] leading-relaxed opacity-80 sm:text-[15px]">
                    {activeFile.slides[slideIdx]?.body}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-3 text-[11.5px] opacity-75">
                  <span className="font-mono-cf">{company.domain}</span>
                  <span>
                    Slide {slideIdx + 1} of {activeFile.slides.length}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={slideIdx === 0}
                  onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
                  className={btn.secondarySm}
                >
                  <ChevronLeft className="size-4" aria-hidden="true" />
                  <span>Previous</span>
                </button>
                <div className="flex items-center gap-0.5">
                  {activeFile.slides.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      aria-label={`Slide ${idx + 1}`}
                      aria-current={idx === slideIdx ? "true" : undefined}
                      onClick={() => setSlideIdx(idx)}
                      className="flex h-6 items-center rounded-full px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]"
                    >
                      <span
                        aria-hidden="true"
                        className={`block h-2 rounded-full transition-all ${
                          idx === slideIdx ? "w-6 bg-[var(--cf-accent)]" : "w-2 bg-[var(--cf-border-strong)]"
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={slideIdx >= activeFile.slides.length - 1}
                  onClick={() =>
                    setSlideIdx((i) => Math.min(activeFile.slides!.length - 1, i + 1))
                  }
                  className={btn.secondarySm}
                >
                  <span>Next</span>
                  <ChevronRight className="size-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {/* Video preview */}
          {activeFile.kind === "video" && (
            <div className="p-4 sm:p-5">
              <div className="relative aspect-[16/9] overflow-hidden rounded-[12px] border border-[var(--cf-border)] bg-[var(--cf-well)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/demo-apps/ride.webp"
                  alt="Ride video preview"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 flex items-center justify-center p-4">
                  <div className="inline-flex items-center gap-2 rounded-full bg-[var(--cf-raised)] px-4 py-2 text-center text-[12.5px] font-semibold text-[var(--cf-text)] shadow-[var(--cf-shadow-panel)]">
                    <Play className="size-3.5 shrink-0 fill-current" aria-hidden="true" />
                    <span>Red Hook Golden-Hour Ride Clip (0:18 · 33.3k views)</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </Card>
      ) : (
        <Card>
          <EmptyState icon={<FileText className="size-5" />} title="Select a file to inspect." />
        </Card>
      )}
    </AppPage>
  );
}
