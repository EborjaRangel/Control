import type {
  AlcanceEvento,
  Dirigente,
  EventoAsistencia,
  Prisma,
  TipoDirigente,
} from "../generated/prisma/client.js";
import { prisma } from "./prisma.js";
import {
  compararDirigentePorApellidosNombre,
  nombreCompleto,
  TIPO_DIRIGENTE_LABEL,
  TIPOS_DIRIGENTE,
} from "./dirigentes.js";
import { variantesColoniaParaBusqueda } from "./colonias.js";
import {
  buildFiltroBuscarDirigentes,
  filtroColoniaDirigente,
  filtroEstatusListado,
} from "./filtro-dirigentes.js";
import { distritoLocalDeSeccion, seccionesDeDistritoLocal } from "./secciones-electorales.js";
import { etiquetaUnidadTerritorial } from "./unidades-territoriales.js";

export function distritoDeDirigente(d: { distritoLocal?: number | null; seccionElectoral: string }) {
  return d.distritoLocal ?? distritoLocalDeSeccion(d.seccionElectoral);
}

export type EventoAlcanceFields = Pick<
  EventoAsistencia,
  | "alcance"
  | "colonia"
  | "seccionElectoral"
  | "unidadTerritorialId"
  | "distritoLocal"
  | "tipoDirigente"
  | "tiposDirigente"
>;

export function tiposElegiblesEvento(evento: EventoAlcanceFields): TipoDirigente[] {
  if (evento.tiposDirigente?.length) {
    return [...evento.tiposDirigente];
  }
  if (evento.alcance === "TIPO_DIRIGENTE" && evento.tipoDirigente) {
    return [evento.tipoDirigente];
  }
  return [...TIPOS_DIRIGENTE];
}

function etiquetaTiposDirigenteEvento(tipos: TipoDirigente[]): string | null {
  if (tipos.length === 0 || tipos.length >= TIPOS_DIRIGENTE.length) return null;
  return `Tipos: ${tipos.map((t) => TIPO_DIRIGENTE_LABEL[t] ?? t).join(", ")}`;
}

export type DirigenteElegibleFields = Pick<
  Dirigente,
  "activo" | "status" | "colonia" | "seccionElectoral" | "unidadTerritorialId" | "tipo"
>;

export type EventoConRelaciones = EventoAsistencia & {
  unidadTerritorial?: {
    id: string;
    clave: string;
    nombre: string;
    tipoUt: string | null;
  } | null;
  _count?: { asistencias: number };
};

export function filtroDirigentesElegibles(evento: EventoAlcanceFields): Prisma.DirigenteWhereInput {
  const tipos = tiposElegiblesEvento(evento);
  const base: Prisma.DirigenteWhereInput = {
    ...filtroEstatusListado(false),
    tipo: { in: tipos },
  };

  switch (evento.alcance) {
    case "COLONIA": {
      const col = evento.colonia ? filtroColoniaDirigente(evento.colonia) : undefined;
      return col ? { ...base, ...col } : { ...base, colonia: evento.colonia ?? undefined };
    }
    case "SECCION":
      return { ...base, seccionElectoral: evento.seccionElectoral ?? undefined };
    case "UNIDAD_TERRITORIAL":
      return { ...base, unidadTerritorialId: evento.unidadTerritorialId ?? undefined };
    case "DISTRITO":
      if (evento.distritoLocal == null) return base;
      return {
        ...base,
        seccionElectoral: { in: seccionesDeDistritoLocal(evento.distritoLocal) },
      };
    case "TIPO_DIRIGENTE":
    case "TODOS":
      return base;
    default:
      return base;
  }
}

export function dirigenteEsElegible(
  dirigente: DirigenteElegibleFields,
  evento: EventoAlcanceFields,
): boolean {
  if (!dirigente.activo || dirigente.status !== "ACTIVO") return false;
  const tipos = tiposElegiblesEvento(evento);
  if (!(tipos as readonly string[]).includes(dirigente.tipo)) return false;
  switch (evento.alcance) {
    case "COLONIA": {
      if (!evento.colonia) return false;
      const variantes = variantesColoniaParaBusqueda(evento.colonia);
      return variantes.length > 0
        ? variantes.includes(dirigente.colonia)
        : dirigente.colonia === evento.colonia;
    }
    case "SECCION":
      return dirigente.seccionElectoral === evento.seccionElectoral;
    case "UNIDAD_TERRITORIAL":
      return dirigente.unidadTerritorialId === evento.unidadTerritorialId;
    case "DISTRITO":
      if (evento.distritoLocal == null) return true;
      return distritoLocalDeSeccion(dirigente.seccionElectoral) === evento.distritoLocal;
    case "TIPO_DIRIGENTE":
    case "TODOS":
      return true;
    default:
      return false;
  }
}

export function etiquetaAlcanceEvento(
  evento: EventoAlcanceFields & {
    unidadTerritorial?: { clave: string; nombre: string } | null;
  },
): string {
  let geo: string;
  switch (evento.alcance) {
    case "COLONIA":
      geo = `Colonia: ${evento.colonia ?? "—"}`;
      break;
    case "SECCION":
      geo = `Sección: ${evento.seccionElectoral ?? "—"}`;
      break;
    case "UNIDAD_TERRITORIAL":
      geo = evento.unidadTerritorial
        ? `UT: ${etiquetaUnidadTerritorial(evento.unidadTerritorial)}`
        : "Unidad territorial";
      break;
    case "DISTRITO":
      geo =
        evento.distritoLocal == null
          ? "Distrito: todos (Coyoacán)"
          : `Distrito local ${evento.distritoLocal}`;
      break;
    case "TIPO_DIRIGENTE":
      geo = `Tipo dirigente (legacy): ${evento.tipoDirigente ?? "—"}`;
      break;
    case "TODOS":
      geo = "Todo Coyoacán (sin filtro territorial)";
      break;
    default:
      geo = "—";
  }
  const tiposLbl = etiquetaTiposDirigenteEvento(tiposElegiblesEvento(evento));
  return tiposLbl ? `${geo} · ${tiposLbl}` : geo;
}

export function serializeEvento(evento: EventoConRelaciones) {
  return {
    id: evento.id,
    titulo: evento.titulo,
    fecha: evento.fecha.toISOString().slice(0, 10),
    hora: evento.hora,
    lugar: evento.lugar,
    tipoOperacion: evento.tipoOperacion,
    alcance: evento.alcance,
    colonia: evento.colonia,
    seccionElectoral: evento.seccionElectoral,
    unidadTerritorial: evento.unidadTerritorial
      ? {
          id: evento.unidadTerritorial.id,
          clave: evento.unidadTerritorial.clave,
          nombre: evento.unidadTerritorial.nombre,
          tipoUt: evento.unidadTerritorial.tipoUt,
        }
      : null,
    distritoLocal: evento.distritoLocal,
    tipoDirigente: evento.tipoDirigente,
    tiposDirigente: evento.tiposDirigente ?? [],
    alcanceLabel: etiquetaAlcanceEvento(evento),
    estado: evento.estado,
    abiertoAt: evento.abiertoAt?.toISOString() ?? null,
    cerradoAt: evento.cerradoAt?.toISOString() ?? null,
    totalAsistencias: evento._count?.asistencias ?? null,
    createdAt: evento.createdAt.toISOString(),
    updatedAt: evento.updatedAt.toISOString(),
  };
}

export async function contarElegibles(evento: EventoAsistencia): Promise<number> {
  return prisma.dirigente.count({ where: filtroDirigentesElegibles(evento) });
}

export async function obtenerEvento(id: string) {
  return prisma.eventoAsistencia.findUnique({
    where: { id },
    include: {
      unidadTerritorial: true,
      _count: { select: { asistencias: true } },
    },
  });
}

export async function enriquecerEvento(evento: EventoConRelaciones) {
  const totalElegibles = await contarElegibles(evento);
  const serialized = serializeEvento(evento);
  const countReg = evento._count?.asistencias ?? 0;
  let totalPersonasMovilizadas: number | null = null;
  if (evento.tipoOperacion === "MOVILIZACION") {
    const agg = await prisma.registroAsistencia.aggregate({
      where: { eventoId: evento.id },
      _sum: { cantidad: true },
    });
    totalPersonasMovilizadas = agg._sum.cantidad ?? 0;
  }
  return {
    ...serialized,
    totalElegibles,
    totalAsistencias: evento.tipoOperacion === "MOVILIZACION" ? totalPersonasMovilizadas : countReg,
    totalPersonasMovilizadas,
    totalFaltas:
      evento.estado === "CERRADO"
        ? evento.tipoOperacion === "MOVILIZACION"
          ? null
          : Math.max(0, totalElegibles - countReg)
        : null,
  };
}

export async function resumenAsistenciaDirigentes() {
  const [dirigentes, eventosContables, registros] = await Promise.all([
    prisma.dirigente.findMany({
      where: { activo: true },
      select: {
        id: true,
        nombre: true,
        primerApellido: true,
        segundoApellido: true,
        tipo: true,
        colonia: true,
        seccionElectoral: true,
        distritoLocal: true,
        unidadTerritorialId: true,
        activo: true,
        status: true,
      },
      orderBy: [{ primerApellido: "asc" }, { nombre: "asc" }],
    }),
    prisma.eventoAsistencia.findMany({
      where: { estado: { in: ["ABIERTO", "CERRADO"] } },
    }),
    prisma.registroAsistencia.findMany({
      where: { evento: { estado: { in: ["ABIERTO", "CERRADO"] } } },
      select: { eventoId: true, dirigenteId: true },
    }),
  ]);

  const asistenciaPorDirigente = new Map<string, Set<string>>();
  for (const r of registros) {
    if (!asistenciaPorDirigente.has(r.dirigenteId)) {
      asistenciaPorDirigente.set(r.dirigenteId, new Set());
    }
    asistenciaPorDirigente.get(r.dirigenteId)!.add(r.eventoId);
  }

  return dirigentes.map((d) => {
    let eventosElegibles = 0;
    let asistencias = 0;
    const asistidos = asistenciaPorDirigente.get(d.id) ?? new Set<string>();

    for (const ev of eventosContables) {
      if (!dirigenteEsElegible(d, ev)) continue;
      eventosElegibles++;
      if (asistidos.has(ev.id)) asistencias++;
    }

    return {
      id: d.id,
      nombreCompleto: nombreCompleto(d),
      tipo: d.tipo,
      colonia: d.colonia,
      seccionElectoral: d.seccionElectoral,
      distritoLocal: distritoDeDirigente(d),
      eventosElegibles,
      asistencias,
      faltas: eventosElegibles - asistencias,
    };
  });
}

export async function detalleAsistenciaDirigente(dirigenteId: string) {
  const dirigente = await prisma.dirigente.findUnique({
    where: { id: dirigenteId },
    include: { unidadTerritorial: true },
  });
  if (!dirigente) return null;

  const eventos = await prisma.eventoAsistencia.findMany({
    where: { estado: { in: ["ABIERTO", "CERRADO"] } },
    orderBy: [{ fecha: "desc" }, { hora: "desc" }],
    include: {
      unidadTerritorial: true,
      _count: { select: { asistencias: true } },
    },
  });

  const registros = await prisma.registroAsistencia.findMany({
    where: { dirigenteId, evento: { estado: { in: ["ABIERTO", "CERRADO"] } } },
    select: { eventoId: true, registradoAt: true },
  });
  const registroMap = new Map(registros.map((r) => [r.eventoId, r.registradoAt]));

  const historial = eventos
    .filter((ev) => dirigenteEsElegible(dirigente, ev))
    .map((ev) => {
      const registradoAt = registroMap.get(ev.id);
      return {
        evento: serializeEvento(ev),
        asistio: Boolean(registradoAt),
        registradoAt: registradoAt?.toISOString() ?? null,
      };
    });

  const asistencias = historial.filter((h) => h.asistio).length;
  const eventosElegibles = historial.length;

  return {
    dirigente: {
      id: dirigente.id,
      nombreCompleto: nombreCompleto(dirigente),
      tipo: dirigente.tipo,
      colonia: dirigente.colonia,
      seccionElectoral: dirigente.seccionElectoral,
    },
    resumen: {
      eventosElegibles,
      asistencias,
      faltas: eventosElegibles - asistencias,
    },
    historial,
  };
}

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

export function esFechaIso(valor: string) {
  return FECHA_ISO.test(valor);
}

/** Dirigentes elegibles de los eventos de una fecha que no tienen registro de asistencia. */
export async function faltasAsistenciaPorFecha(fechaIso: string) {
  const fecha = new Date(`${fechaIso}T12:00:00.000Z`);
  const eventos = await prisma.eventoAsistencia.findMany({
    where: { fecha },
    include: { unidadTerritorial: true },
    orderBy: [{ hora: "asc" }, { titulo: "asc" }],
  });

  type Falta = {
    id: string;
    nombreCompleto: string;
    tipo: string;
    colonia: string;
    seccionElectoral: string;
    distritoLocal: number | null;
    eventos: string[];
    primerApellido: string;
    segundoApellido: string | null;
    nombre: string;
  };

  const faltasMap = new Map<string, Falta>();

  for (const ev of eventos) {
    const [elegibles, registros] = await Promise.all([
      prisma.dirigente.findMany({
        where: filtroDirigentesElegibles(ev),
        select: {
          id: true,
          nombre: true,
          primerApellido: true,
          segundoApellido: true,
          tipo: true,
          colonia: true,
          seccionElectoral: true,
          distritoLocal: true,
        },
      }),
      prisma.registroAsistencia.findMany({
        where: { eventoId: ev.id },
        select: { dirigenteId: true },
      }),
    ]);
    const asistieron = new Set(registros.map((r) => r.dirigenteId));
    const tipoEv = ev.tipoOperacion === "MOVILIZACION" ? "Movilización" : "Pase de lista";
    const estadoEv =
      ev.estado === "CERRADO" ? "Cerrado" : ev.estado === "ABIERTO" ? "Abierto" : "Programado";
    const etiquetaEvento = `${ev.titulo} (${tipoEv} · ${estadoEv})`;
    for (const d of elegibles) {
      if (asistieron.has(d.id)) continue;
      const existente = faltasMap.get(d.id);
      if (existente) {
        existente.eventos.push(etiquetaEvento);
        continue;
      }
      faltasMap.set(d.id, {
        id: d.id,
        nombreCompleto: nombreCompleto(d),
        tipo: d.tipo,
        colonia: d.colonia,
        seccionElectoral: d.seccionElectoral,
        distritoLocal: distritoDeDirigente(d),
        eventos: [etiquetaEvento],
        primerApellido: d.primerApellido,
        segundoApellido: d.segundoApellido,
        nombre: d.nombre,
      });
    }
  }

  const faltas = [...faltasMap.values()]
    .sort((a, b) => compararDirigentePorApellidosNombre(a, b))
    .map((fila) => ({
      id: fila.id,
      nombreCompleto: fila.nombreCompleto,
      tipo: fila.tipo,
      colonia: fila.colonia,
      seccionElectoral: fila.seccionElectoral,
      distritoLocal: fila.distritoLocal,
      eventos: fila.eventos,
    }));

  return {
    fecha: fechaIso,
    eventos: eventos.map((e) => ({
      id: e.id,
      titulo: e.titulo,
      estado: e.estado,
      hora: e.hora,
      tipoOperacion: e.tipoOperacion,
    })),
    faltas,
  };
}

/** Borra todos los escaneos del evento (solo si sigue ABIERTO). No cierra el evento. */
export async function vaciarRegistrosEventoAsistencia(eventoId: string) {
  const evento = await obtenerEvento(eventoId);
  if (!evento) {
    return { ok: false as const, status: 404, error: "Evento no encontrado" };
  }
  if (evento.estado !== "ABIERTO") {
    return {
      ok: false as const,
      status: 400,
      error: "Solo se pueden vaciar registros de un evento con pase abierto",
    };
  }
  const antes = await prisma.registroAsistencia.count({ where: { eventoId } });
  const deleted = await prisma.registroAsistencia.deleteMany({ where: { eventoId } });
  return {
    ok: true as const,
    status: 200,
    eliminados: deleted.count,
    registrosAntes: antes,
    evento,
  };
}

export type DirigenteOrganizacionRecordEnEvento = {
  id: string;
  nombreCompleto: string;
  tipo: string;
  colonia: string;
  seccionElectoral: string;
  elegibleEnEvento: boolean;
  asistio: boolean;
  totalMovilizados: number | null;
  registradoAt: string | null;
  registradoPor: { username: string } | null;
  registros: {
    id: string;
    cantidad: number;
    registradoAt: string;
    registradoPor: { username: string } | null;
  }[];
};

/** Cualquier tipo de dirigente (D1–D4, transversal, organización): registro en un solo evento. */
export async function buscarRecordDirigentesOrganizacionEnEvento(
  evento: EventoConRelaciones,
  buscar: string,
): Promise<DirigenteOrganizacionRecordEnEvento[]> {
  const texto = buscar.trim();
  if (texto.length < 2) return [];

  const filtroBuscar = await buildFiltroBuscarDirigentes(texto);
  if (!filtroBuscar) return [];

  const dirigentes = await prisma.dirigente.findMany({
    where: {
      ...filtroEstatusListado(false),
      tipo: { in: [...TIPOS_DIRIGENTE] },
      ...filtroBuscar,
    },
    select: {
      id: true,
      nombre: true,
      primerApellido: true,
      segundoApellido: true,
      tipo: true,
      colonia: true,
      seccionElectoral: true,
      activo: true,
      status: true,
      unidadTerritorialId: true,
    },
    take: 12,
    orderBy: [{ primerApellido: "asc" }, { segundoApellido: "asc" }, { nombre: "asc" }],
  });

  if (dirigentes.length === 0) return [];

  const ids = dirigentes.map((d) => d.id);
  const registros = await prisma.registroAsistencia.findMany({
    where: { eventoId: evento.id, dirigenteId: { in: ids } },
    include: {
      registradoPor: { select: { username: true } },
    },
    orderBy: { registradoAt: "desc" },
  });

  const porDirigente = new Map<string, typeof registros>();
  for (const r of registros) {
    const list = porDirigente.get(r.dirigenteId) ?? [];
    list.push(r);
    porDirigente.set(r.dirigenteId, list);
  }

  const esMovilizacion = evento.tipoOperacion === "MOVILIZACION";

  return dirigentes.map((d) => {
    const regs = porDirigente.get(d.id) ?? [];
    let totalMov = 0;
    let ultimo: (typeof registros)[number] | null = null;
    for (const r of regs) {
      totalMov += r.cantidad ?? 1;
      if (!ultimo || r.registradoAt >= ultimo.registradoAt) ultimo = r;
    }
    const asistio = esMovilizacion ? totalMov > 0 : Boolean(ultimo);

    return {
      id: d.id,
      nombreCompleto: nombreCompleto(d),
      tipo: d.tipo,
      colonia: d.colonia,
      seccionElectoral: d.seccionElectoral,
      elegibleEnEvento: dirigenteEsElegible(d, evento),
      asistio,
      totalMovilizados: esMovilizacion ? totalMov : null,
      registradoAt: ultimo?.registradoAt.toISOString() ?? null,
      registradoPor: ultimo?.registradoPor
        ? { username: ultimo.registradoPor.username }
        : null,
      registros: regs.map((r) => ({
        id: r.id,
        cantidad: r.cantidad,
        registradoAt: r.registradoAt.toISOString(),
        registradoPor: r.registradoPor ? { username: r.registradoPor.username } : null,
      })),
    };
  });
}
