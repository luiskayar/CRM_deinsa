"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { BoardType, CardItem, Comment, Contact, NegotiationStatus } from "@/lib/types";

function createCommentId() {
  return `comment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// El pipeline dejó de existir (otro administrador lo eliminó).
class PipelineNotFoundError extends Error {}

// La sesión terminó (cierre de sesión en otra pestaña o mientras el tablero
// seguía consultando la API): el proxy responde 401.
class SessionEndedError extends Error {}

// Lectura puntual a través de tu propia API segura (para exportar a Excel)
export async function fetchBoardCards(
  boardType: BoardType,
  pipelineId: string
): Promise<CardItem[]> {
  const params = new URLSearchParams({ type: boardType, pipeline: pipelineId });
  const res = await fetch(`/api/board?${params}`);
  if (res.status === 404) throw new PipelineNotFoundError("Pipeline no encontrado");
  if (res.status === 401) throw new SessionEndedError("Sesión terminada");
  if (!res.ok) throw new Error(`Error fetching board (HTTP ${res.status})`);
  return await res.json();
}

export function useBoard(boardType: BoardType, pipelineId: string) {
  const router = useRouter();
  const [cards, setCards] = useState<CardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Aviso de edición concurrente (respuesta 409 del servidor).
  const [conflict, setConflict] = useState<string | null>(null);

  const loadCards = useCallback(async () => {
    try {
      const data = await fetchBoardCards(boardType, pipelineId);
      setCards(data);
      setError(null);
    } catch (err: unknown) {
      if (err instanceof PipelineNotFoundError) {
        // La ruta raíz de la sección resuelve el primer pipeline de la BD.
        router.replace(`/${boardType}`);
        return;
      }
      if (err instanceof SessionEndedError) {
        router.replace("/login");
        return;
      }
      console.error(err);
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setLoading(false);
    }
  }, [boardType, pipelineId, router]);

  // Simulamos el tiempo real consultando la API de forma segura
  useEffect(() => {
    const init = async () => {
      await loadCards();
    };
    init();
    
    const interval = setInterval(loadCards, 10000);
    return () => clearInterval(interval);
  }, [loadCards]);

  const cardsByColumn = useMemo(() => {
    const map: Record<string, CardItem[]> = {};
    for (const card of cards) {
      if (!map[card.columnId]) map[card.columnId] = [];
      map[card.columnId].push(card);
    }
    return map;
  }, [cards]);

  // Función interna para hablar con la API. Devuelve true si el servidor aceptó
  // el cambio; false ante un conflicto de concurrencia (409), que además deja
  // un aviso y recarga los datos más recientes.
  async function apiRequest(
    action: string,
    id?: string,
    payload?: unknown,
    expectedUpdatedAt?: string | null
  ) {
    const res = await fetch("/api/board", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: boardType, pipelineId, action, id, payload, expectedUpdatedAt }),
    });

    if (res.status === 409) {
      const data = await res.json().catch(() => null);
      setConflict(
        data?.error ??
          "Esta tarjeta fue modificada por otra persona. Recarga para ver los cambios."
      );
      await loadCards(); // Traemos la versión más reciente.
      return false;
    }

    await loadCards(); // Refrescamos los datos después de escribir
    return res.ok;
  }

  async function moveCard(cardId: string, newColumnId: string) {
    const current = cards.find((card) => card.id === cardId);
    // UI Optimista
    setCards((prev) =>
      prev.map((card) => (card.id === cardId ? { ...card, columnId: newColumnId } : card))
    );
    await apiRequest("move", cardId, { columnId: newColumnId }, current?.updatedAt);
  }

  async function addCard(columnId: string, name: string) {
    await apiRequest("add", undefined, {
      name,
      columnId,
      createdAt: new Date().toISOString(),
      comments: [],
    });
  }

  async function updateCard(
    cardId: string,
    updates: {
      name?: string;
      comments?: Comment[];
      newComments?: string[];
      contacts?: Contact[];
      status?: NegotiationStatus | null;
    }
  ) {
    const payload: Record<string, unknown> = {};
    const optimisticPatch: Partial<CardItem> = {};

    if (updates.name !== undefined) {
      payload.name = updates.name;
      optimisticPatch.name = updates.name;
    }
    if (updates.comments !== undefined) {
      const addedComments: Comment[] = (updates.newComments ?? []).map((text) => ({
        id: createCommentId(),
        text,
        createdAt: new Date().toISOString(),
      }));
      const mergedComments = [...updates.comments, ...addedComments];
      payload.comments = mergedComments;
      optimisticPatch.comments = mergedComments;
    }
    if (updates.contacts !== undefined) {
      payload.contacts = updates.contacts;
      optimisticPatch.contacts = updates.contacts;
    }
    if (updates.status !== undefined) {
      payload.status = updates.status;
      optimisticPatch.status = updates.status ?? undefined;
    }

    const current = cards.find((card) => card.id === cardId);

    // UI Optimista: igual que moveCard, no esperamos al fetch (ni al
    // siguiente ciclo de polling) para reflejar el cambio en pantalla.
    setCards((prev) =>
      prev.map((card) => (card.id === cardId ? { ...card, ...optimisticPatch } : card))
    );

    return apiRequest("update", cardId, payload, current?.updatedAt);
  }

  async function deleteCard(cardId: string) {
    setCards((prev) => prev.filter((card) => card.id !== cardId));
    await apiRequest("delete", cardId);
  }

  return {
    cards,
    cardsByColumn,
    loading,
    error,
    conflict,
    dismissConflict: () => setConflict(null),
    moveCard,
    addCard,
    updateCard,
    deleteCard,
  };
}