"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { RegistroDifusionForm } from "@/components/RegistroDifusionForm";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/api";
import { canViewOwnDirigente } from "@/lib/mi-panel";
import type { DirigenteDifusionPanelDTO } from "@/lib/difusion";

export default function NuevoRegistroDifusionPage() {
  const { dirigenteId } = useParams<{ dirigenteId: string }>();
  const router = useRouter();
  const { isStaff, user } = useAuth();
  const puedeRegistrarAqui = isStaff || user?.dirigenteId === dirigenteId;
  const [panel, setPanel] = useState<DirigenteDifusionPanelDTO | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const res = await apiFetch(`/api/difusion/dirigentes/${dirigenteId}`);
    if (res.ok) setPanel((await res.json()) as DirigenteDifusionPanelDTO);
    setLoading(false);
  }, [dirigenteId]);

  useEffect(() => {
    if (!canViewOwnDirigente(user, dirigenteId) || !puedeRegistrarAqui) {
      router.replace(`/difusion/dirigentes/${dirigenteId}`);
      return;
    }
    void load();
  }, [user, dirigenteId, puedeRegistrarAqui, router, load]);

  if (loading) return <p className="text-ink-secondary">Cargando…</p>;
  if (!panel || !panel.materialEscaneado || panel.campanasActivas.length === 0) {
    const aviso = !panel
      ? "No se pudo cargar la difusión de este dirigente."
      : !panel.materialEscaneado
        ? panel.entregaMaterial
          ? `Aún no fue escaneado en «${panel.entregaMaterial.titulo}». Sin ese escaneo no puede registrar acciones.`
          : "No hay una entrega de material abierta. El dirigente debe ser escaneado en esa entrega para registrar acciones."
        : "No hay campañas activas para registrar acciones.";
    return (
      <div className="space-y-4">
        <div className="alert-info">{aviso}</div>
        <Link href={`/difusion/dirigentes/${dirigenteId}`} className="btn-secondary btn-responsive">
          Volver
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="page-header">
        <div>
          <h1 className="page-title">Registrar acción de difusión</h1>
          <p className="page-subtitle">Fotografía del evento y ubicación en mapa.</p>
        </div>
      </div>
      <RegistroDifusionForm
        campanas={panel.campanasActivas}
        dirigenteId={isStaff ? dirigenteId : undefined}
        onSuccess={() => router.push(`/difusion/dirigentes/${dirigenteId}`)}
        onCancel={() => router.push(`/difusion/dirigentes/${dirigenteId}`)}
      />
    </div>
  );
}
