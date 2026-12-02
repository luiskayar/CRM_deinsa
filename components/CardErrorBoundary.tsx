"use client";

import { Component, ReactNode } from "react";

// Aísla el render de una sola tarjeta: si un registro corrupto revienta
// (p. ej. un estado inválido o datos inesperados), solo esa tarjeta muestra un
// aviso y el resto del tablero sigue funcionando. Antes, un único registro malo
// tumbaba toda la página ("This page couldn't load").
export class CardErrorBoundary extends Component<
  { children: ReactNode; cardName?: string },
  { hasError: boolean }
> {
  constructor(props: { children: ReactNode; cardName?: string }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error("Error al renderizar una tarjeta:", this.props.cardName, error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-lg border border-red-900 bg-red-950/40 p-3 text-xs text-red-300">
          <p className="font-medium">No se pudo mostrar esta tarjeta.</p>
          {this.props.cardName && (
            <p className="mt-1 break-words text-red-400/80">{this.props.cardName}</p>
          )}
          <p className="mt-1 text-red-400/70">
            El registro podría estar dañado. El resto del tablero sigue disponible.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}
