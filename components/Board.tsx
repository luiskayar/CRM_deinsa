"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragEndEvent,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  BOARD_COLUMNS,
  BOARD_ITEM_DELETE_PHRASE,
  BOARD_ITEM_LABEL,
  BOARD_ITEM_NEW_LABEL,
  BOARD_ITEM_OF_PHRASE,
  BOARD_LABELS,
  EXPORT_SHEET_NAME,
} from "@/lib/constants";
import { getCardContacts } from "@/lib/contact";
import { cardsToExportRows, EXPORT_HEADERS, exportRowsToPdf, exportSheetsToExcel } from "@/lib/export";
import { downloadImportTemplate, importWorkbookFile, ImportSheetOutcome } from "@/lib/import";
import { normalizeText } from "@/lib/search";
import { BoardType, CardItem, Pipeline } from "@/lib/types";
import { fetchBoardCards, useBoard } from "@/hooks/useBoard";
import { Column } from "./Column";
import { CardModal } from "./CardModal";
import { ImportResultModal } from "./ImportResultModal";
import { SearchBar } from "./SearchBar";
import { ZadarmaPhone } from "./ZadarmaPhone";

const OTHER_BOARD_TYPE: Record<BoardType, BoardType> = {
  negociaciones: "alianzas",
  alianzas: "negociaciones",
};

const AUTO_SCROLL_SPEED = 12; 
const ARROW_SCROLL_STEP = 288; 

export function Board({ boardType, pipeline, rolUsuario = "visualizador" }: { boardType: BoardType; pipeline: Pipeline; rolUsuario?: string }) {
  const {
    cards,
    loading,
    error,
    conflict,
    dismissConflict,
    moveCard,
    addCard,
    updateCard,
    deleteCard,
  } = useBoard(boardType, pipeline.id);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const columns = BOARD_COLUMNS[boardType];
  const itemLabel = BOARD_ITEM_LABEL[boardType];
  const itemOfPhrase = BOARD_ITEM_OF_PHRASE[boardType];
  const newItemLabel = BOARD_ITEM_NEW_LABEL[boardType];

  const isSearching = search.trim().length > 0;
  
  // 🔥 Solo los administradores y usuarios pueden editar o importar
  const puedeEditar = rolUsuario === "administrador" || rolUsuario === "usuario";

  const filteredCards = useMemo(() => {
    if (!isSearching) return cards;
    const query = normalizeText(search.trim());
    return cards.filter((card) => {
      const contacts = getCardContacts(card);
      const haystack = [card.name, ...contacts.flatMap((c) => [c.name, c.email, c.phone])]
        .filter(Boolean)
        .join(" ");
      return normalizeText(haystack).includes(query);
    });
  }, [cards, isSearching, search]);

  const filteredCardsByColumn = useMemo(() => {
    const map: Record<string, CardItem[]> = {};
    for (const card of filteredCards) {
      if (!map[card.columnId]) map[card.columnId] = [];
      map[card.columnId].push(card);
    }
    return map;
  }, [filteredCards]);

  const [exporting, setExporting] = useState<"pdf" | "excel" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  async function handleExportPdf() {
    setExportError(null);
    setExporting("pdf");
    try {
      await exportRowsToPdf({
        title: `${BOARD_LABELS[boardType]} — ${pipeline.name} — Deinsa CRM`,
        headers: EXPORT_HEADERS,
        rows: cardsToExportRows(filteredCards, columns),
        filename: `${pipeline.id}-${boardType}-${new Date().toISOString().slice(0, 10)}.pdf`,
      });
    } catch (err) {
      console.error(err);
      setExportError("No se pudo generar el PDF.");
    } finally {
      setExporting(null);
    }
  }

  async function handleExportExcel() {
    setExportError(null);
    setExporting("excel");
    try {
      const otherBoardType = OTHER_BOARD_TYPE[boardType];
      const otherCards = await fetchBoardCards(otherBoardType, pipeline.id);
      const currentSheet = {
        name: EXPORT_SHEET_NAME[boardType],
        headers: EXPORT_HEADERS,
        rows: cardsToExportRows(filteredCards, columns, "excel"),
      };
      const otherSheet = {
        name: EXPORT_SHEET_NAME[otherBoardType],
        headers: EXPORT_HEADERS,
        rows: cardsToExportRows(otherCards, BOARD_COLUMNS[otherBoardType], "excel"),
      };
      await exportSheetsToExcel({
        sheets: boardType === "negociaciones" ? [currentSheet, otherSheet] : [otherSheet, currentSheet],
        filename: `deinsa-crm-${pipeline.id}-${new Date().toISOString().slice(0, 10)}.xlsx`,
      });
    } catch (err) {
      console.error(err);
      setExportError("No se pudo generar el Excel.");
    } finally {
      setExporting(null);
    }
  }

  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<ImportSheetOutcome[] | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  // Menú "Más acciones" (solo en celular, QA 4.3).
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!actionsOpen) return;
    function handleClick(e: MouseEvent) {
      if (!actionsRef.current?.contains(e.target as Node)) setActionsOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [actionsOpen]);

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setImportError(null);
    setImporting(true);
    try {
      // Los duplicados se detectan en el servidor contra la base completa.
      const outcomes = await importWorkbookFile(file, boardType, pipeline.id);
      setImportResult(outcomes);
    } catch (err) {
      console.error(err);
      setImportError("No se pudo leer el archivo. Verifica que sea un Excel válido.");
    } finally {
      setImporting(false);
    }
  }

  const scrollRef = useRef<HTMLDivElement>(null);
  const autoScrollIntervalRef = useRef<number | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollEdges = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 1);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateScrollEdges();
    el.addEventListener("scroll", updateScrollEdges);
    const observer = new ResizeObserver(updateScrollEdges);
    observer.observe(el);
    window.addEventListener("resize", updateScrollEdges);
    return () => {
      el.removeEventListener("scroll", updateScrollEdges);
      observer.disconnect();
      window.removeEventListener("resize", updateScrollEdges);
    };
  }, [updateScrollEdges, filteredCardsByColumn]);

  const stopAutoScroll = useCallback(() => {
    if (autoScrollIntervalRef.current !== null) {
      window.clearInterval(autoScrollIntervalRef.current);
      autoScrollIntervalRef.current = null;
    }
  }, []);

  const startAutoScroll = useCallback(
    (direction: "left" | "right") => {
      stopAutoScroll();
      autoScrollIntervalRef.current = window.setInterval(() => {
        const el = scrollRef.current;
        if (!el) return;
        const before = el.scrollLeft;
        el.scrollBy({ left: direction === "left" ? -AUTO_SCROLL_SPEED : AUTO_SCROLL_SPEED });
        if (el.scrollLeft === before) stopAutoScroll();
      }, 16);
    },
    [stopAutoScroll]
  );

  useEffect(() => stopAutoScroll, [stopAutoScroll]);

  // Mouse: arrastra tras moverse 8px (ágil en escritorio). Táctil: requiere
  // mantener pulsado 200ms antes de arrastrar, para que deslizar el tablero no
  // arrastre tarjetas por accidente (QA 4.10).
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } })
  );

  function handleDragEnd(event: DragEndEvent) {
    if (!puedeEditar) return; 
    
    const { active, over } = event;
    if (!over) return;
    const cardId = String(active.id);
    const newColumnId = String(over.id);
    moveCard(cardId, newColumnId);
  }

  const selectedCard = cards.find((c) => c.id === selectedCardId) ?? null;

  // Botones de exportar/importar, reutilizados en línea (escritorio) y dentro del
  // menú "Más acciones" (celular). En el menú ocupan todo el ancho y 44px de alto.
  function renderActions(menu: boolean) {
    const base = menu
      ? "flex min-h-[44px] w-full items-center justify-start rounded-md border border-neutral-700 px-3 py-2.5 text-left text-sm text-neutral-300 hover:border-deinsa-orange hover:text-deinsa-orange disabled:cursor-not-allowed disabled:opacity-50"
      : "rounded-md border border-neutral-700 px-3 py-1.5 text-xs text-neutral-300 hover:border-deinsa-orange hover:text-deinsa-orange disabled:cursor-not-allowed disabled:opacity-50";
    const close = () => setActionsOpen(false);
    return (
      <>
        <button
          type="button"
          onClick={() => {
            close();
            handleExportPdf();
          }}
          disabled={exporting !== null}
          className={base}
        >
          {exporting === "pdf" ? "Generando..." : "Exportar PDF"}
        </button>
        <button
          type="button"
          onClick={() => {
            close();
            handleExportExcel();
          }}
          disabled={exporting !== null}
          className={base}
        >
          {exporting === "excel" ? "Generando..." : "Exportar Excel"}
        </button>
        {puedeEditar && (
          <>
            <button
              type="button"
              onClick={() => {
                close();
                downloadImportTemplate();
              }}
              className={base}
            >
              Plantilla de importación
            </button>
            <button
              type="button"
              onClick={() => {
                close();
                importInputRef.current?.click();
              }}
              disabled={importing}
              className={base}
            >
              {importing ? "Importando..." : "Importar Excel"}
            </button>
          </>
        )}
      </>
    );
  }

  if (error) {
    return (
      <div className="m-6 rounded-lg border border-red-900 bg-red-950/40 p-4 text-sm text-red-300">
        No se pudo conectar con la base de datos: {error}
      </div>
    );
  }

  if (loading) {
    return <div className="p-6 text-sm text-neutral-500">Cargando tablero...</div>;
  }

  return (
    <DndContext id={`board-${boardType}`} sensors={sensors} onDragEnd={handleDragEnd}>
      <ZadarmaPhone />
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Buscar por nombre, contacto o correo..."
        />

        {/* Escritorio: acciones en línea */}
        <div className="hidden items-center gap-2 md:flex">{renderActions(false)}</div>

        {/* Celular: menú "Más acciones" (evita que los botones se partan) */}
        <div ref={actionsRef} className="relative md:hidden">
          <button
            type="button"
            onClick={() => setActionsOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={actionsOpen}
            className="flex min-h-[44px] items-center gap-2 rounded-md border border-neutral-700 px-3 py-2 text-sm text-neutral-300 hover:border-deinsa-orange hover:text-deinsa-orange"
          >
            Más acciones
            <span className={`text-xs transition-transform ${actionsOpen ? "rotate-180" : ""}`}>▾</span>
          </button>
          {actionsOpen && (
            <div
              role="menu"
              className="absolute right-0 top-full z-20 mt-1 flex w-60 max-w-[85vw] flex-col gap-1 rounded-md border border-neutral-700 bg-neutral-900 p-2 shadow-xl"
            >
              {renderActions(true)}
            </div>
          )}
        </div>

        {puedeEditar && (
          <input
            ref={importInputRef}
            type="file"
            accept=".xlsx"
            onChange={handleImportFile}
            className="hidden"
          />
        )}
      </div>

      {exportError && (
        <div className="mx-6 mt-2 shrink-0 rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-xs text-red-300">
          {exportError}
        </div>
      )}

      {importError && (
        <div className="mx-6 mt-2 shrink-0 rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-xs text-red-300">
          {importError}
        </div>
      )}

      {conflict && (
        <div className="mx-6 mt-2 flex shrink-0 items-start justify-between gap-3 rounded-md border border-amber-800 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
          <span>{conflict}</span>
          <button
            type="button"
            onClick={dismissConflict}
            className="shrink-0 text-amber-300 hover:text-amber-100"
            aria-label="Cerrar aviso"
          >
            ✕
          </button>
        </div>
      )}

      {isSearching && filteredCards.length === 0 ? (
        <div className="m-6 rounded-lg border border-neutral-800 bg-neutral-900 p-4 text-sm text-neutral-400">
          No se encontraron resultados para &quot;{search.trim()}&quot;.
        </div>
      ) : (
        <div className="relative min-h-0 flex-1">
          <button
            type="button"
            aria-label="Ver columnas anteriores"
            tabIndex={canScrollLeft ? 0 : -1}
            onMouseEnter={() => startAutoScroll("left")}
            onMouseLeave={stopAutoScroll}
            onClick={() =>
              scrollRef.current?.scrollBy({ left: -ARROW_SCROLL_STEP, behavior: "smooth" })
            }
            className={`absolute left-0 top-1/2 z-10 hidden h-20 w-11 -translate-y-1/2 items-center justify-center rounded-r-full border border-l-0 border-neutral-700 bg-neutral-900/80 text-4xl text-neutral-200 shadow-lg backdrop-blur transition-opacity duration-200 hover:border-deinsa-orange hover:text-deinsa-orange md:flex ${
              canScrollLeft ? "opacity-100" : "pointer-events-none opacity-0"
            }`}
          >
            ‹
          </button>

          <div
            ref={scrollRef}
            className="board-scroll flex h-full gap-4 overflow-x-auto p-4 pb-20 sm:p-6 sm:pb-4"
          >
            {columns.map((column) => (
              <Column
                key={column.id}
                column={column}
                cards={filteredCardsByColumn[column.id] ?? []}
                itemLabel={itemLabel}
                newItemLabel={newItemLabel}
                onCardClick={setSelectedCardId}
                onAddCard={(name) => addCard(column.id, name)}
                puedeEditar={puedeEditar} /* 🔥 Aquí bloqueamos los botones de nueva tarjeta al fondo de la columna */
              />
            ))}
          </div>

          <button
            type="button"
            aria-label="Ver columnas siguientes"
            tabIndex={canScrollRight ? 0 : -1}
            onMouseEnter={() => startAutoScroll("right")}
            onMouseLeave={stopAutoScroll}
            onClick={() =>
              scrollRef.current?.scrollBy({ left: ARROW_SCROLL_STEP, behavior: "smooth" })
            }
            className={`absolute right-0 top-1/2 z-10 hidden h-20 w-11 -translate-y-1/2 items-center justify-center rounded-l-full border border-r-0 border-neutral-700 bg-neutral-900/80 text-4xl text-neutral-200 shadow-lg backdrop-blur transition-opacity duration-200 hover:border-deinsa-orange hover:text-deinsa-orange md:flex ${
              canScrollRight ? "opacity-100" : "pointer-events-none opacity-0"
            }`}
          >
            ›
          </button>
        </div>
      )}

      {selectedCard && (
        <CardModal
          card={selectedCard}
          itemLabel={itemLabel}
          itemOfPhrase={itemOfPhrase}
          deletePhrase={BOARD_ITEM_DELETE_PHRASE[boardType]}
          onClose={() => setSelectedCardId(null)}
          onSave={updateCard}
          onDelete={deleteCard}
          readonly={!puedeEditar}
        />
      )}

      {importResult && (
        <ImportResultModal outcomes={importResult} onClose={() => setImportResult(null)} />
      )}
    </DndContext>
  );
}