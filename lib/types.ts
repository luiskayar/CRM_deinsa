export type BoardType = "negociaciones" | "alianzas";

export type Pipeline = {
  /** Slug generado a partir del nombre; también es el id del documento y el segmento de la URL. */
  id: string;
  name: string;
  createdAt?: string;
};

export type Comment = {
  id: string;
  text: string;
  createdAt: string;
};

// Un dato faltante (p. ej. importado desde Excel sin correo) se guarda como null.
export type Contact = {
  name: string | null;
  role: string | null;
  email: string | null;
  countryCode: string;
  phone: string | null;
};

export type NegotiationStatus = "pausada" | "activa" | "muyActiva";

export type CardItem = {
  id: string;
  name: string;
  columnId: string;
  createdAt: string;
  comments: Comment[];
  /** @deprecated usa `contacts`; se conserva para leer tarjetas guardadas antes de RF-01b. */
  contact?: Contact | null;
  contacts?: Contact[];
  status?: NegotiationStatus;
  /** Id del pipeline al que pertenece la tarjeta (tabla crm_pipelines). */
  pipelineId?: string;
  /**
   * Marca de la última modificación (ISO). Control de concurrencia optimista:
   * el cliente la reenvía al guardar y, si no coincide con la de la BD, el
   * servidor responde 409. Puede faltar en tarjetas anteriores a la migración.
   */
  updatedAt?: string;
};

export type Column = {
  id: string;
  label: string;
};
