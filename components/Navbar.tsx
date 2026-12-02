"use client";

import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BOARD_LABELS } from "@/lib/constants";
import { BoardType } from "@/lib/types";
import { PipelineSelector } from "./PipelineSelector";
import { UserProfileModal } from "./UserProfileModal";

const TABS: BoardType[] = ["negociaciones", "alianzas"];

interface NavbarProps {
  rolUsuario?: string; 
  nombreUsuario?: string;
}

export function Navbar({ rolUsuario = "visualizador", nombreUsuario = "" }: NavbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const params = useParams<{ pipeline?: string }>();
  // El pipeline actual sale de la ruta; ya no hay un id por defecto hardcodeado.
  const pipelineId = params.pipeline;

  // Menú hamburguesa (solo celular, QA 4.1). Los enlaces y acciones del panel lo
  // cierran al usarse (onClick), así que no hace falta un efecto por ruta.
  const [menuOpen, setMenuOpen] = useState(false);

  // Ambos pueden administrar (crear/renombrar)
  const puedeAdministrar = rolUsuario === "administrador" || rolUsuario === "usuario";
  // Solo el administrador maestro puede borrar pipelines
  const puedeBorrar = rolUsuario === "administrador";

  // En /login ocultamos el teléfono de Zadarma. El widget nativo se inyecta en
  // <body> y, al navegar por SPA (p. ej. el logout hace router.push("/login")),
  // sobrevive al cambio de ruta y seguiría flotando sobre el login. Aquí solo
  // marcamos <html> con una clase; el ocultado es puramente CSS (globals.css),
  // así NO tocamos el motor de llamadas: en otras rutas todo sigue igual.
  useEffect(() => {
    const enLogin = pathname === "/login";
    document.documentElement.classList.toggle("crm-hide-phone", enLogin);
    return () => {
      document.documentElement.classList.remove("crm-hide-phone");
    };
  }, [pathname]);

  useEffect(() => {
    if (pathname === "/login") return;

    let timeoutId: NodeJS.Timeout;
    const resetTimer = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(async () => {
        await fetch("/api/logout", { method: "POST" });
        router.push("/login");
      }, 900000); 
    };

    window.addEventListener("mousemove", resetTimer);
    window.addEventListener("keydown", resetTimer);
    window.addEventListener("scroll", resetTimer);
    window.addEventListener("click", resetTimer);

    resetTimer();

    return () => {
      window.removeEventListener("mousemove", resetTimer);
      window.removeEventListener("keydown", resetTimer);
      window.removeEventListener("scroll", resetTimer);
      window.removeEventListener("click", resetTimer);
      clearTimeout(timeoutId);
    };
  }, [pathname, router]);

  if (pathname === "/login") {
    return null;
  }

  const handleLogout = async () => {
    await fetch("/api/logout", { method: "POST" });
    router.push("/login");
  };

  return (
    <header className="border-b border-neutral-800 bg-neutral-950">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4">
        <div className="flex min-w-0 items-center gap-8">
          <span className="shrink-0 text-lg font-bold tracking-wide text-neutral-100">
            DEINSA <span className="text-deinsa-orange">CRM</span>
          </span>

          {/* Escritorio: selector + pestañas en línea */}
          {pipelineId && (
            <div className="hidden min-w-0 items-center gap-8 md:flex">
              <PipelineSelector
                currentPipelineId={pipelineId}
                canManage={puedeAdministrar}
                canDelete={puedeBorrar}
              />

              <nav className="flex gap-6">
                {TABS.map((boardType) => {
                  const href = `/${pipelineId}/${boardType}`;
                  const active = pathname?.startsWith(href);
                  return (
                    <Link
                      key={boardType}
                      href={href}
                      className={`border-b-2 pb-1 text-sm font-medium transition-colors ${
                        active
                          ? "border-deinsa-orange text-neutral-50"
                          : "border-transparent text-neutral-400 hover:text-neutral-200"
                      }`}
                    >
                      {BOARD_LABELS[boardType]}
                    </Link>
                  );
                })}
              </nav>
            </div>
          )}
        </div>

        {/* Escritorio: perfil + cerrar sesión */}
        <div className="hidden items-center gap-4 md:flex">
          <UserProfileModal rolUsuario={rolUsuario} nombreUsuario={nombreUsuario} />
          <button
            onClick={handleLogout}
            className="text-sm font-medium text-neutral-400 transition hover:text-white"
          >
            Cerrar Sesión
          </button>
        </div>

        {/* Celular: botón hamburguesa */}
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Menú"
          aria-expanded={menuOpen}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-neutral-700 text-neutral-200 hover:border-deinsa-orange md:hidden"
        >
          {menuOpen ? "✕" : "☰"}
        </button>
      </div>

      {/* Celular: panel desplegable */}
      {menuOpen && (
        <div className="flex flex-col gap-3 border-t border-neutral-800 px-4 py-3 md:hidden">
          {pipelineId && (
            <>
              <PipelineSelector
                currentPipelineId={pipelineId}
                canManage={puedeAdministrar}
                canDelete={puedeBorrar}
                fullWidth
              />
              <nav className="flex flex-col gap-1">
                {TABS.map((boardType) => {
                  const href = `/${pipelineId}/${boardType}`;
                  const active = pathname?.startsWith(href);
                  return (
                    <Link
                      key={boardType}
                      href={href}
                      onClick={() => setMenuOpen(false)}
                      className={`flex min-h-[44px] items-center rounded-md px-3 text-sm font-medium transition-colors ${
                        active
                          ? "bg-neutral-900 text-deinsa-orange"
                          : "text-neutral-300 hover:bg-neutral-900 hover:text-neutral-100"
                      }`}
                    >
                      {BOARD_LABELS[boardType]}
                    </Link>
                  );
                })}
              </nav>
            </>
          )}

          <div className="flex items-center justify-between gap-3 border-t border-neutral-800 pt-3">
            <UserProfileModal rolUsuario={rolUsuario} nombreUsuario={nombreUsuario} />
            <button
              onClick={handleLogout}
              className="flex min-h-[44px] items-center rounded-md px-3 text-sm font-medium text-neutral-400 transition hover:text-white"
            >
              Cerrar Sesión
            </button>
          </div>
        </div>
      )}
    </header>
  );
}