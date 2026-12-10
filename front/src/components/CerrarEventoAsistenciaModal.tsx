"use client";

import { useEffect, useState } from "react";

type Props = {
  open: boolean;
  tituloEvento?: string;
  busy?: boolean;
  error?: string | null;
  /** vaciar: borra escaneos de prueba; el evento sigue abierto. reabrir: conserva los registros. */
  variant?: "cerrar" | "vaciar" | "reabrir";
  onClose: () => void;
  onConfirm: (codigoCierre: string) => void | Promise<void>;
};

export function CerrarEventoAsistenciaModal({
  open,
  tituloEvento,
  busy = false,
  error,
  variant = "cerrar",
  onClose,
  onConfirm,
}: Props) {
  const esVaciar = variant === "vaciar";
  const esReabrir = variant === "reabrir";
  const [codigo, setCodigo] = useState("");

  useEffect(() => {
    if (!open) setCodigo("");
  }, [open]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" role="presentation" onClick={() => !busy && onClose()}>
      <div
        className="modal-panel max-w-md"
        role="dialog"
        aria-labelledby="cerrar-evento-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="cerrar-evento-title" className={esReabrir ? "section-title" : "section-title text-danger"}>
          {esReabrir ? "Reabrir evento" : esVaciar ? "Dejar registros en cero" : "Cerrar evento"}
        </h3>
        {tituloEvento ? (
          <p className="mt-1 text-sm font-medium text-ink">{tituloEvento}</p>
        ) : null}
        <p className="mt-3 text-sm text-ink-secondary">
          {esReabrir
            ? "Solo el developer puede autorizar con el código. Los registros ya hechos se conservan. Al reabrirlo se pueden seguir sumando asistencias o movilizaciones."
            : esVaciar
              ? "Solo el developer puede autorizar con el código. Se borrarán todos los escaneos de este evento (incluidas pruebas); el pase seguirá abierto para el día del evento."
              : "Solo el developer puede autorizar el cierre con el código. Ingresa el código en el campo para cerrar este evento; ya no se podrán registrar más escaneos hasta que se reabra."}
        </p>
        <label className="label mt-4 block">
          {esReabrir ? "Código del developer" : esVaciar ? "Código de autorización" : "Código de cierre"}
          <input
            type="password"
            className="input mt-1"
            value={codigo}
            autoComplete="off"
            inputMode="numeric"
            disabled={busy}
            placeholder="Código proporcionado por el developer"
            onChange={(e) => setCodigo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && codigo.trim() && !busy) {
                void onConfirm(codigo.trim());
              }
            }}
          />
        </label>
        {error ? <div className="alert-error mt-3 text-sm">{error}</div> : null}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-ghost btn-responsive" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className={esReabrir ? "btn-primary btn-responsive" : "btn-danger btn-responsive"}
            disabled={busy || !codigo.trim()}
            onClick={() => void onConfirm(codigo.trim())}
          >
            {busy
              ? esReabrir
                ? "Reabriendo…"
                : esVaciar
                  ? "Vaciando…"
                  : "Cerrando…"
              : esReabrir
                ? "Reabrir evento"
                : esVaciar
                  ? "Vaciar registros"
                  : "Cerrar evento"}
          </button>
        </div>
      </div>
    </div>
  );
}