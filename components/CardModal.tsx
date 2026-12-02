"use client";

import { useEffect, useState } from "react";
import { CardItem, Comment, Contact, NegotiationStatus } from "@/lib/types";
import { COUNTRY_CODES, STATUS_CONFIG } from "@/lib/constants";
import { getCardContacts } from "@/lib/contact";
import { validateEmail, validatePhone } from "@/lib/validation/board";

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("es", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function CardModal({
  card,
  itemLabel,
  itemOfPhrase,
  deletePhrase,
  onClose,
  onSave,
  onDelete,
  readonly = false, // 🔥 Nueva propiedad que soluciona el error y bloquea la edición
}: {
  card: CardItem;
  itemLabel: string;
  itemOfPhrase: string;
  /** Frase con artículo correcto, p. ej. "esta negociación" / "este aliado". */
  deletePhrase: string;
  onClose: () => void;
  onSave: (
    cardId: string,
    updates: {
      name?: string;
      comments?: Comment[];
      newComments?: string[];
      contacts?: Contact[];
      status?: NegotiationStatus | null;
    }
  ) => void;
  onDelete: (cardId: string) => void;
  readonly?: boolean;
}) {
  const [name, setName] = useState(card.name);
  const [nameError, setNameError] = useState<string | null>(null);
  const [comments, setComments] = useState<Comment[]>(card.comments);
  const [draftComments, setDraftComments] = useState<string[]>([]);
  const [commentText, setCommentText] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Confirmaciones nuevas (QA 5.2 borrar contacto, 5.3 cerrar con cambios).
  const [confirmingDeleteContact, setConfirmingDeleteContact] = useState<number | null>(null);
  const [confirmingClose, setConfirmingClose] = useState(false);

  const [status, setStatus] = useState<NegotiationStatus | null>(card.status ?? null);

  // Guardado unificado (QA 5.1): el estado NO se guarda al instante, se incluye
  // en el borrador y se persiste todo junto al pulsar "Guardar".
  function handleStatusChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const value = e.target.value as NegotiationStatus | "";
    setStatus(value === "" ? null : value);
  }

  const initialContacts = getCardContacts(card);
  const [contacts, setContacts] = useState<Contact[]>(initialContacts);
  const [editingIndex, setEditingIndex] = useState<number | "new" | null>(
    initialContacts.length === 0 && !readonly ? "new" : null // 🔥 No abre para agregar si es readonly
  );
  const [contactName, setContactName] = useState("");
  const [contactRole, setContactRole] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactCountryCode, setContactCountryCode] = useState(COUNTRY_CODES[0].code);
  const [contactCountryIso, setContactCountryIso] = useState(COUNTRY_CODES[0].iso);
  const [contactPhone, setContactPhone] = useState("");
  const [contactError, setContactError] = useState<string | null>(null);

  function resetContactForm() {
    setContactName("");
    setContactRole("");
    setContactEmail("");
    setContactCountryCode(COUNTRY_CODES[0].code);
    setContactCountryIso(COUNTRY_CODES[0].iso);
    setContactPhone("");
    setContactError(null);
  }

  function handleContactCountryChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const iso = e.target.value;
    const entry = COUNTRY_CODES.find((c) => c.iso === iso);
    setContactCountryIso(iso);
    if (entry) {
      setContactCountryCode(entry.code);
    }
  }

  function handleAddContactClick() {
    resetContactForm();
    setEditingIndex("new");
  }

  function handleEditContactClick(index: number) {
    const target = contacts[index];
    setContactName(target.name ?? "");
    setContactRole(target.role ?? "");
    setContactEmail(target.email ?? "");
    setContactCountryCode(target.countryCode);
    setContactCountryIso(
      COUNTRY_CODES.find((c) => c.code === target.countryCode)?.iso ??
        COUNTRY_CODES[0].iso
    );
    setContactPhone(target.phone ?? "");
    setContactError(null);
    setEditingIndex(index);
  }

  function handleCancelContactForm() {
    setContactError(null);
    setEditingIndex(null);
  }

  async function handleSaveContact() {
    const trimmedName = contactName.trim();
    if (!trimmedName) {
      setContactError("El nombre es obligatorio.");
      return;
    }
    // Mismas reglas que el servidor (fuente de verdad), para feedback inmediato.
    const emailCheck = validateEmail(contactEmail);
    if (!emailCheck.ok) {
      setContactError(emailCheck.error);
      return;
    }
    const phoneCheck = validatePhone(contactPhone);
    if (!phoneCheck.ok) {
      setContactError(phoneCheck.error);
      return;
    }

    const newContact: Contact = {
      name: trimmedName,
      role: contactRole.trim() || null,
      email: emailCheck.value,
      countryCode: contactCountryCode,
      phone: phoneCheck.value,
    };

    const updatedContacts =
      editingIndex === "new"
        ? [...contacts, newContact]
        : contacts.map((c, i) => (i === editingIndex ? newContact : c));

    // Solo borrador local; se persiste al pulsar "Guardar" (QA 5.1).
    setContactError(null);
    setContacts(updatedContacts);
    setEditingIndex(null);
  }

  function handleDeleteContact(index: number) {
    const updatedContacts = contacts.filter((_, i) => i !== index);
    setContacts(updatedContacts);
    setConfirmingDeleteContact(null);
    if (editingIndex === index) {
      resetContactForm();
      setEditingIndex(null);
    }
  }

  function renderContactForm() {
    if (readonly) return null; // 🔥 Seguro adicional para que no se renderice si es visualizador
    return (
      <div className="flex flex-col gap-2 rounded-md border border-neutral-800 bg-neutral-900 p-3">
        <input
          value={contactName}
          onChange={(e) => setContactName(e.target.value)}
          placeholder="Nombre completo"
          className="rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-sm text-neutral-100 outline-none focus:border-deinsa-orange"
        />
        <input
          value={contactRole}
          onChange={(e) => setContactRole(e.target.value)}
          placeholder="Puesto"
          className="rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-sm text-neutral-100 outline-none focus:border-deinsa-orange"
        />
        <input
          value={contactEmail}
          onChange={(e) => setContactEmail(e.target.value)}
          type="email"
          placeholder="Correo electrónico"
          className="rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-sm text-neutral-100 outline-none focus:border-deinsa-orange"
        />
        {/* Celular: país y teléfono en filas separadas para evitar el
            desbordamiento horizontal (QA 4.6.2). */}
        <div className="flex flex-col gap-2 sm:flex-row">
          <select
            value={contactCountryIso}
            onChange={handleContactCountryChange}
            className="w-full min-w-0 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-sm text-neutral-100 outline-none focus:border-deinsa-orange sm:w-36 sm:shrink-0"
          >
            {COUNTRY_CODES.map((c) => (
              <option key={c.iso} value={c.iso}>
                {c.country} ({c.code})
              </option>
            ))}
          </select>
          <input
            value={contactPhone}
            onChange={(e) => setContactPhone(e.target.value)}
            placeholder="Teléfono"
            className="w-full min-w-0 flex-1 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-sm text-neutral-100 outline-none focus:border-deinsa-orange"
          />
        </div>
        {contactError && <p className="text-xs text-red-400">{contactError}</p>}
        <div className="flex justify-end gap-2">
          <button
            onClick={handleCancelContactForm}
            className="rounded-md border border-neutral-700 px-3 py-1.5 text-xs text-neutral-400 hover:text-neutral-200"
          >
            Cancelar
          </button>
          <button
            onClick={handleSaveContact}
            className="rounded-md bg-deinsa-orange px-3 py-1.5 text-xs font-semibold text-neutral-950 hover:bg-deinsa-orange-dark hover:text-neutral-100"
          >
            Guardar contacto
          </button>
        </div>
      </div>
    );
  }

  function addDraftComment() {
    const trimmed = commentText.trim();
    if (!trimmed) return;
    setDraftComments((prev) => [...prev, trimmed]);
    setCommentText("");
  }

  function deleteComment(commentId: string) {
    setComments((prev) => prev.filter((c) => c.id !== commentId));
  }

  function deleteDraftComment(index: number) {
    setDraftComments((prev) => prev.filter((_, i) => i !== index));
  }

  function handleSave() {
    // Nombre vacío: se muestra el error, no se cierra en silencio (QA 5.4).
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError("El nombre es obligatorio.");
      return;
    }
    // Guardado unificado (QA 5.1): nombre, estado, contactos y comentarios juntos.
    onSave(card.id, {
      name: trimmed,
      status,
      contacts,
      comments,
      newComments: draftComments,
    });
    onClose();
  }

  function handleDelete() {
    onDelete(card.id);
    onClose();
  }

  // ¿Hay cambios sin guardar? (QA 5.3)
  const dirty =
    !readonly &&
    (name.trim() !== card.name ||
      (status ?? null) !== (card.status ?? null) ||
      draftComments.length > 0 ||
      JSON.stringify(comments) !== JSON.stringify(card.comments) ||
      JSON.stringify(contacts) !== JSON.stringify(initialContacts));

  // Cierre desde la X, clic afuera o Escape: si hay cambios, pide confirmación.
  function requestClose() {
    if (dirty) setConfirmingClose(true);
    else onClose();
  }

  // Escape cierra el modal (o cancela el sub-diálogo abierto). QA 5.3.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (confirmingClose) return setConfirmingClose(false);
      if (confirmingDelete) return setConfirmingDelete(false);
      if (confirmingDeleteContact !== null) return setConfirmingDeleteContact(null);
      if (dirty) setConfirmingClose(true);
      else onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirmingClose, confirmingDelete, confirmingDeleteContact, dirty, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-0 sm:p-4"
      onClick={requestClose}
    >
      {/* Celular: pantalla completa con un solo scroll vertical (QA 4.6).
          Escritorio (sm+): tarjeta centrada con encabezado/pie fijos. */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-full flex-col overflow-y-auto rounded-none border border-neutral-800 bg-neutral-950 shadow-xl sm:h-auto sm:max-h-[85vh] sm:max-w-lg sm:overflow-hidden sm:rounded-xl"
      >
        <div className="flex shrink-0 items-start justify-between border-b border-neutral-800 px-5 py-4">
          <div className="min-w-0 flex-1">
            <label className="mb-1 block text-xs uppercase tracking-wide text-neutral-500">
              Nombre {itemOfPhrase} {itemLabel}
            </label>
            
            {/* 🔥 Si es readonly solo muestra el texto, de lo contrario muestra el input */}
            {readonly ? (
              <div className="w-full break-words px-2 py-1.5 text-base font-medium text-neutral-100">
                {name}
              </div>
            ) : (
              <>
                <input
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (nameError) setNameError(null);
                  }}
                  aria-invalid={Boolean(nameError)}
                  className={`w-full rounded-md border bg-neutral-900 px-2 py-1.5 text-base font-medium text-neutral-100 outline-none ${
                    nameError
                      ? "border-red-500 focus:border-red-500"
                      : "border-neutral-700 focus:border-deinsa-orange"
                  }`}
                />
                {nameError && <p className="mt-1 text-xs text-red-400">{nameError}</p>}
              </>
            )}

            <p className="mt-1.5 text-xs text-neutral-500">
              Creada el {formatDateTime(card.createdAt)}
            </p>
            <div className="mt-2">
              <label className="mb-1 block text-xs uppercase tracking-wide text-neutral-500">
                Estado
              </label>
              <select
                value={status ?? ""}
                onChange={handleStatusChange}
                disabled={readonly} // 🔥 Bloquea el cambio de estado si es visualizador
                className="rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-sm text-neutral-100 outline-none focus:border-deinsa-orange disabled:opacity-70 disabled:cursor-not-allowed"
              >
                <option value="">Sin estado</option>
                {(Object.keys(STATUS_CONFIG) as NegotiationStatus[]).map((key) => (
                  <option key={key} value={key}>
                    {STATUS_CONFIG[key].label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            onClick={requestClose}
            className="ml-4 text-neutral-500 hover:text-neutral-200"
            aria-label="Cerrar"
          >
            ✕
          </button>
        </div>

        <div className="px-5 py-4 sm:flex-1 sm:overflow-y-auto">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">
            Contactos
          </h3>
          <div className="flex flex-col gap-2">
            {contacts.map((c, index) =>
              editingIndex === index ? (
                <div key={index}>{renderContactForm()}</div>
              ) : confirmingDeleteContact === index ? (
                // Confirmación antes de borrar un contacto (QA 5.2).
                <div
                  key={index}
                  className="flex items-center justify-between gap-3 rounded-md border border-red-900 bg-red-950/30 px-3 py-2"
                >
                  <span className="min-w-0 break-words text-xs text-neutral-300">
                    ¿Eliminar a {c.name ?? "este contacto"}? No se puede recuperar.
                  </span>
                  <div className="flex shrink-0 gap-2">
                    <button
                      onClick={() => setConfirmingDeleteContact(null)}
                      className="rounded-md border border-neutral-700 px-2 py-1 text-xs text-neutral-400 hover:text-neutral-200"
                    >
                      Cancelar
                    </button>
                    <button
                      onClick={() => handleDeleteContact(index)}
                      className="rounded-md bg-red-600 px-2 py-1 text-xs font-semibold text-neutral-50 hover:bg-red-700"
                    >
                      Eliminar
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  key={index}
                  className="flex items-start justify-between gap-3 rounded-md border border-neutral-800 bg-neutral-900 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="break-words text-sm text-neutral-200">
                      {c.name ?? "Sin nombre"}
                      {c.role && <span className="text-neutral-500"> — {c.role}</span>}
                    </p>
                    <p className="mt-1 break-words text-xs text-neutral-500">{c.email || "Sin correo"}</p>
                    <p className="break-words text-xs text-neutral-500">
                      {c.countryCode} {c.phone || "Sin teléfono"}
                    </p>
                  </div>
                  
                  {/* 🔥 Oculta los botones de Editar y Eliminar contacto si es visualizador */}
                  {!readonly && (
                    <div className="flex shrink-0 items-center gap-3">
                      {c.phone && (
                        <button
                          onClick={() =>
                            window.dispatchEvent(
                              new CustomEvent("crm:llamar", {
                                detail: { phone: `${c.countryCode}${(c.phone ?? "").replace(/\D/g, "")}` },
                              })
                            )
                          }
                          title={`Llamar a ${c.name ?? "contacto"}`}
                          className="text-xs text-neutral-400 hover:text-green-400"
                        >
                          📞 Llamar
                        </button>
                      )}
                      <button
                        onClick={() => handleEditContactClick(index)}
                        className="text-xs text-neutral-400 hover:text-deinsa-orange"
                      >
                        Editar
                      </button>
                      <button
                        onClick={() => setConfirmingDeleteContact(index)}
                        className="text-neutral-500 hover:text-red-400"
                        aria-label="Eliminar contacto"
                        title="Eliminar contacto"
                      >
                        ✕
                      </button>
                    </div>
                  )}
                </div>
              )
            )}

            {editingIndex === "new" && renderContactForm()}

            {contacts.length === 0 && editingIndex === null && (
              <p className="text-sm text-neutral-600">Todavía no hay contactos.</p>
            )}
          </div>

          {/* 🔥 Oculta el botón de agregar contacto si es visualizador */}
          {!readonly && editingIndex === null && (
            <button
              onClick={handleAddContactClick}
              className="mt-2 w-full rounded-md border border-dashed border-neutral-700 py-1.5 text-xs text-neutral-400 hover:border-deinsa-orange hover:text-deinsa-orange"
            >
              + Agregar contacto
            </button>
          )}

          <h3 className="mb-2 mt-5 border-t border-neutral-800 pt-4 text-xs font-semibold uppercase tracking-wide text-neutral-500">
            Historial de comentarios
          </h3>
          <div className="flex flex-col gap-2">
            {comments.map((comment) => (
              <div
                key={comment.id}
                className="flex items-start justify-between gap-3 rounded-md border border-neutral-800 bg-neutral-900 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="break-words text-sm text-neutral-200">{comment.text}</p>
                  <p className="mt-1 text-xs text-neutral-500">
                    {formatDateTime(comment.createdAt)}
                  </p>
                </div>
                
                {/* 🔥 Oculta la "X" para borrar comentarios al visualizador */}
                {!readonly && (
                  <button
                    onClick={() => deleteComment(comment.id)}
                    className="text-neutral-500 hover:text-red-400"
                    aria-label="Eliminar comentario"
                    title="Eliminar comentario"
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
            {draftComments.map((text, i) => (
              <div
                key={`draft-${i}`}
                className="flex items-start justify-between gap-3 rounded-md border border-deinsa-orange/40 bg-deinsa-orange/5 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="break-words text-sm text-neutral-200">{text}</p>
                  <p className="mt-1 text-xs text-deinsa-orange">Sin guardar</p>
                </div>
                <button
                  onClick={() => deleteDraftComment(i)}
                  className="text-neutral-500 hover:text-red-400"
                  aria-label="Eliminar comentario"
                  title="Eliminar comentario"
                >
                  ✕
                </button>
              </div>
            ))}
            {comments.length === 0 && draftComments.length === 0 && (
              <p className="text-sm text-neutral-600">Todavía no hay comentarios.</p>
            )}
          </div>
        </div>

        {/* 🔥 Footer condicional: Si es readonly solo muestra el botón de Cerrar, sino muestra todos los controles */}
        {readonly ? (
          <div className="flex shrink-0 justify-end border-t border-neutral-800 px-5 py-4">
            <button
              onClick={onClose}
              className="rounded-md border border-neutral-700 px-4 py-1.5 text-sm font-medium text-neutral-300 hover:bg-neutral-800 hover:text-white transition"
            >
              Cerrar
            </button>
          </div>
        ) : (
          <div className="shrink-0 border-t border-neutral-800 px-5 py-4">
            <label className="mb-1.5 block text-xs uppercase tracking-wide text-neutral-500">
              Agregar comentario
            </label>
            <textarea
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              rows={2}
              placeholder="Escribe un comentario..."
              className="w-full resize-none rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-sm text-neutral-100 outline-none focus:border-deinsa-orange"
            />
            {/* Celular: botones apilados a ancho completo (QA 4.6.3). */}
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:justify-between">
              <button
                onClick={addDraftComment}
                className="flex min-h-[44px] w-full items-center justify-center rounded-md border border-neutral-700 px-3 text-xs text-neutral-300 hover:border-deinsa-orange hover:text-deinsa-orange sm:min-h-0 sm:w-auto sm:py-1.5"
              >
                Agregar comentario
              </button>
              <div className="flex flex-col gap-2 sm:flex-row">
                <button
                  onClick={onClose}
                  className="flex min-h-[44px] w-full items-center justify-center rounded-md border border-neutral-700 px-3 text-xs text-neutral-400 hover:text-neutral-200 sm:min-h-0 sm:w-auto sm:py-1.5"
                >
                  Cerrar sin guardar
                </button>
                <button
                  onClick={handleSave}
                  className="flex min-h-[44px] w-full items-center justify-center rounded-md bg-deinsa-orange px-4 text-xs font-semibold text-neutral-950 hover:bg-deinsa-orange-dark hover:text-neutral-100 sm:min-h-0 sm:w-auto sm:py-1.5"
                >
                  Guardar
                </button>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-neutral-800 pt-3">
              {confirmingDelete ? (
                <div className="flex w-full items-center justify-between">
                  <span className="text-xs text-neutral-400">
                    ¿Eliminar {deletePhrase} permanentemente?
                  </span>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setConfirmingDelete(false)}
                      className="rounded-md border border-neutral-700 px-3 py-1.5 text-xs text-neutral-400 hover:text-neutral-200"
                    >
                      Cancelar
                    </button>
                    <button
                      onClick={handleDelete}
                      className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-neutral-50 hover:bg-red-700"
                    >
                      Sí, eliminar
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => setConfirmingDelete(true)}
                  className="text-xs text-red-400 hover:text-red-300"
                >
                  Eliminar {itemLabel}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Aviso de cambios sin guardar al cerrar con X / afuera / Escape (QA 5.3). */}
      {confirmingClose && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4"
          onClick={(e) => {
            e.stopPropagation();
            setConfirmingClose(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-lg border border-neutral-800 bg-neutral-900 p-5 shadow-2xl"
          >
            <h3 className="text-sm font-semibold text-neutral-100">Cambios sin guardar</h3>
            <p className="mt-2 text-sm text-neutral-400">
              Tienes cambios sin guardar. ¿Cerrar y descartarlos?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setConfirmingClose(false)}
                className="rounded-md border border-neutral-700 px-3 py-1.5 text-xs text-neutral-300 hover:text-neutral-100"
              >
                Seguir editando
              </button>
              <button
                onClick={() => {
                  setConfirmingClose(false);
                  onClose();
                }}
                className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-neutral-50 hover:bg-red-700"
              >
                Cerrar sin guardar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}