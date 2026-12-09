"use client";

import React, { useState } from "react";
import {
  Folder,
  FileText,
  Table,
  Presentation,
  Film,
  Search,
  Plus,
  ChevronLeft,
  ChevronRight,
  Save,
} from "lucide-react";
import { CompanyWorkspace, LibraryFile } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";

const FOLDERS: LibraryFile["folder"][] = ["Company", "Sales", "Marketing", "Engineering"];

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

  const iconForKind = (kind: LibraryFile["kind"]) => {
    switch (kind) {
      case "csv":
        return <Table className="size-4 text-[#2e9a4a]" />;
      case "slides":
        return <Presentation className="size-4 text-[#b97c00]" />;
      case "video":
        return <Film className="size-4 text-[#8657ea]" />;
      default:
        return <FileText className="size-4 text-[#1c6fd9]" />;
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/app-rail/rail-files.svg" alt="" className="size-5" />
          <h2 className="text-[14px] font-semibold text-[var(--cf-text)]">Files</h2>
          <span className="text-[12px] text-[var(--cf-text-50)]">
            {company.files.length} shared agent artifacts
          </span>
        </div>

        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="cf-glass-btn inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-medium"
        >
          <Plus className="size-3.5" />
          <span>New Document</span>
        </button>
      </header>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Library Tree */}
        <aside className="hidden sm:flex w-[188px] shrink-0 flex-col border-r border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] p-2.5 space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[var(--cf-text-40)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search files"
              className="h-7 w-full rounded-[7px] bg-[var(--cf-well)] pl-8 pr-2 text-[12px] focus:outline-none"
            />
          </div>

          <nav className="space-y-0.5">
            <button
              type="button"
              onClick={() => setActiveFolder("All")}
              className={`flex w-full items-center justify-between rounded-[7px] px-2.5 py-1.5 text-[12.5px] font-medium ${
                activeFolder === "All"
                  ? "bg-[var(--cf-well)] text-[var(--cf-text)]"
                  : "text-[var(--cf-text-70)] hover:bg-[var(--cf-hover)]"
              }`}
            >
              <span className="flex items-center gap-2">
                <Folder className="size-4 text-[#3d86ee]" />
                <span>All files</span>
              </span>
              <span className="text-[11px] text-[var(--cf-text-40)]">{company.files.length}</span>
            </button>

            {FOLDERS.map((fld) => {
              const count = company.files.filter((f) => f.folder === fld).length;
              return (
                <button
                  key={fld}
                  type="button"
                  onClick={() => setActiveFolder(fld)}
                  className={`flex w-full items-center justify-between rounded-[7px] px-2.5 py-1.5 text-[12.5px] font-medium ${
                    activeFolder === fld
                      ? "bg-[var(--cf-well)] text-[var(--cf-text)]"
                      : "text-[var(--cf-text-70)] hover:bg-[var(--cf-hover)]"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Folder className="size-4 text-[#5fa8f5]" />
                    <span>{fld}</span>
                  </span>
                  <span className="text-[11px] text-[var(--cf-text-40)]">{count}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* File List */}
        <section className="flex w-full md:w-[270px] shrink-0 flex-col border-r border-[var(--cf-border-subtle)] bg-[var(--cf-surface)]">
          {creating && (
            <form
              onSubmit={handleCreateFile}
              className="border-b border-[var(--cf-border-subtle)] bg-[var(--cf-well)] p-3 space-y-2"
            >
              <input
                type="text"
                required
                value={newFileName}
                onChange={(e) => setNewFileName(e.target.value)}
                placeholder="filename.md"
                className="h-7 w-full rounded-[6px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2 text-[12px]"
              />
              <div className="flex items-center justify-between">
                <select
                  value={newFolder}
                  onChange={(e) => setNewFolder(e.target.value as LibraryFile["folder"])}
                  className="rounded-[6px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2 py-0.5 text-[11px]"
                >
                  {FOLDERS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="rounded-[6px] bg-[#202020] dark:bg-white px-2.5 py-1 text-[11px] font-medium text-white dark:text-[#202020]"
                >
                  Create
                </button>
              </div>
            </form>
          )}

          <ul className="cf-scroll flex-1 divide-y divide-[var(--cf-border-subtle)] overflow-y-auto">
            {filtered.map((f) => {
              const selected = activeFile?.id === f.id;
              return (
                <li key={f.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(f.id);
                      setSlideIdx(0);
                      setEditingDoc(null);
                    }}
                    className={`flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left transition-colors ${
                      selected
                        ? "bg-[#dcecff]/55 dark:bg-[#1e3a5f]/45"
                        : "hover:bg-[var(--cf-hover)]"
                    }`}
                  >
                    {iconForKind(f.kind)}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-medium text-[var(--cf-text)]">
                        {f.name}
                      </p>
                      <p className="text-[10.5px] text-[var(--cf-text-50)]">
                        {f.folder} · {f.updatedAt}
                      </p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {/* File Viewer / Editor */}
        <section className="hidden md:flex flex-1 flex-col bg-[var(--cf-raised)] p-6 overflow-y-auto">
          {activeFile ? (
            <div className="flex-1 flex flex-col space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--cf-border-subtle)] pb-3">
                <div className="flex items-center gap-2">
                  {iconForKind(activeFile.kind)}
                  <h3 className="text-[15px] font-semibold text-[var(--cf-text)]">
                    {activeFile.folder} / {activeFile.name}
                  </h3>
                </div>
                {activeFile.kind === "document" && (
                  <div>
                    {editingDoc !== null ? (
                      <button
                        type="button"
                        onClick={handleSaveDoc}
                        className="inline-flex items-center gap-1.5 rounded-[7px] bg-[#202020] dark:bg-white px-3 py-1 text-[12px] font-medium text-white dark:text-[#202020]"
                      >
                        <Save className="size-3.5" />
                        <span>Save</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditingDoc(activeFile.body || "")}
                        className="cf-glass-btn rounded-[7px] px-3 py-1 text-[12px] font-medium"
                      >
                        Edit Markdown
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Document Viewer / Editor */}
              {activeFile.kind === "document" &&
                (editingDoc !== null ? (
                  <textarea
                    value={editingDoc}
                    onChange={(e) => setEditingDoc(e.target.value)}
                    className="font-mono-cf flex-1 min-h-[340px] w-full rounded-[10px] border border-[var(--cf-border)] bg-[var(--cf-well)] p-4 text-[12.5px] leading-relaxed text-[var(--cf-text)] focus:outline-none"
                  />
                ) : (
                  <div className="rounded-[12px] bg-[var(--cf-surface)] border border-[var(--cf-border-subtle)] p-5 whitespace-pre-wrap text-[13.5px] leading-relaxed text-[var(--cf-text-90)]">
                    {activeFile.body}
                  </div>
                ))}

              {/* CSV Spreadsheet Viewer */}
              {activeFile.kind === "csv" && activeFile.csvRows && (
                <div className="overflow-x-auto rounded-[11px] border border-[var(--cf-border)]">
                  <table className="w-full text-left text-[12.5px]">
                    <thead className="bg-[var(--cf-well)] text-[11px] uppercase tracking-wider text-[var(--cf-text-50)]">
                      <tr>
                        {activeFile.csvRows[0]?.map((col, i) => (
                          <th key={i} className="px-3.5 py-2.5 font-semibold">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--cf-border-subtle)]">
                      {activeFile.csvRows.slice(1).map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-[var(--cf-hover)]">
                          {row.map((cell, cIdx) => (
                            <td key={cIdx} className="px-3.5 py-2.5 text-[var(--cf-text-90)]">
                              {cIdx === 3 ? (
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                                    cell === "Replied"
                                      ? "bg-[#2e9a4a]/15 text-[#2e9a4a]"
                                      : "bg-[var(--cf-well)] text-[var(--cf-text-70)]"
                                  }`}
                                >
                                  {cell}
                                </span>
                              ) : (
                                cell
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Slide Deck Player (wholesale-deck.slides) */}
              {activeFile.kind === "slides" && activeFile.slides && (
                <div className="space-y-4">
                  <div className="flex aspect-[16/9] flex-col justify-between rounded-[16px] bg-gradient-to-br from-[#19191d] via-[#232329] to-[#121215] p-8 text-white shadow-lg">
                    <span className="font-mono-cf text-[11px] uppercase tracking-[0.16em] text-[#a3d95b]">
                      {activeFile.slides[slideIdx]?.eyebrow}
                    </span>
                    <div className="space-y-2.5 max-w-lg">
                      <h4 className="font-mark text-[34px] leading-tight text-white">
                        {activeFile.slides[slideIdx]?.title}
                      </h4>
                      <p className="text-[15px] leading-relaxed text-white/80">
                        {activeFile.slides[slideIdx]?.body}
                      </p>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-white/45">
                      <span>{company.domain}</span>
                      <span>
                        Slide {slideIdx + 1} of {activeFile.slides.length}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      disabled={slideIdx === 0}
                      onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
                      className="cf-glass-btn inline-flex items-center gap-1 rounded-[8px] px-3 py-1.5 text-[12px] font-medium disabled:opacity-40"
                    >
                      <ChevronLeft className="size-3.5" />
                      <span>Previous</span>
                    </button>
                    <div className="flex gap-1.5">
                      {activeFile.slides.map((_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setSlideIdx(idx)}
                          className={`h-2 rounded-full transition-all ${
                            idx === slideIdx
                              ? "w-6 bg-[#202020] dark:bg-white"
                              : "w-2 bg-[var(--cf-border)]"
                          }`}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={slideIdx >= activeFile.slides.length - 1}
                      onClick={() =>
                        setSlideIdx((i) => Math.min(activeFile.slides!.length - 1, i + 1))
                      }
                      className="cf-glass-btn inline-flex items-center gap-1 rounded-[8px] px-3 py-1.5 text-[12px] font-medium disabled:opacity-40"
                    >
                      <span>Next</span>
                      <ChevronRight className="size-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Video Media Preview */}
              {activeFile.kind === "video" && (
                <div className="space-y-3">
                  <div className="relative overflow-hidden rounded-[14px] border border-[var(--cf-border)] bg-black aspect-[16/9]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/demo-apps/ride.webp"
                      alt="Ride video preview"
                      className="h-full w-full object-cover opacity-90"
                    />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                      <div className="rounded-full bg-white/90 px-4 py-2 text-[12.5px] font-semibold text-[#202020] shadow-lg">
                        ▶ Red Hook Golden-Hour Ride Clip (0:18 · 33.3k views)
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center text-[13px] text-[var(--cf-text-50)]">
              Select a file to inspect.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
