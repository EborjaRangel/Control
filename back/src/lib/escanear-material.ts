import { Prisma } from "../generated/prisma/client.js";
import type { Request, Response } from "express";
import { prisma } from "./prisma.js";
import { codigoQrDesdeTextoQr } from "./codigo-qr.js";
import { nombreCompleto } from "./dirigentes.js";
import { registrarAuditoria } from "./audit.js";
import { usuarioPaseListaPorClave } from "./usuario-pase-lista.js";
import {
  cantidadMovilizacionDesdeCuerpo,
  claveDesdeEscaneo,
  eventoIdDesdeEscaneo,
  rawCodigoDesdeEscaneo,
} from "./escanear-asistencia.js";
import {
  mensajeFueraVigencia,
  vigenciaEntregaMaterialActiva,
} from "./material-entrega.js";

export const MENSAJE_MATERIAL_ENTREGADO = "Material entregado";
export const MENSAJE_MATERIAL_DUPLICADO = "Este dirigente ya recogió el material de este evento";
export const MENSAJE_SIN_ENTREGA_ABIERTA = "No hay una entrega de material abierta";
export const MENSAJE_CLAVE_INCORRECTA = "Código incorrecto";
export const MENSAJE_QR_INVALIDO = "El QR es inválido";
export const MENSAJE_NO_CONVOCADO = "El dirigente no está en la lista de este evento";
export const MENSAJE_CANTIDAD_MATERIAL = "Indica la cantidad de material (número entero mayor que cero)";
const CANTIDAD_MATERIAL_MAX = 100_000;

export type EventoEntregaResumen = { id: string; titulo: string };

export type EstadoEntregaMaterial = {
  abierto: boolean;
  /** Un solo evento vigente; si hay varios, null y usa `eventos`. */
  evento: EventoEntregaResumen | null;
  eventos: EventoEntregaResumen[];
  mensaje: string | null;
};

export type ResultadoEscaneoMaterial =
  | {
      ok: true;
      status: 201;
      codigo: "MATERIAL_ENTREGADO";
      mensaje: string;
      evento: EventoEntregaResumen;
      dirigente: {
        id: string;
        nombreCompleto: string;
        tipo: string;
        colonia: string;
        seccionElectoral: string;
      };
      registradoAt: string;
      cantidad: number;
    }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409;
      codigo:
        | "QR_INVALIDO"
        | "ENTREGA_CERRADA"
        | "MATERIAL_DUPLICADO"
        | "CLAVE_INCORRECTA"
        | "CANTIDAD_INVALIDA"
        | "NO_CONVOCADO";
      mensaje: string;
      evento?: EventoEntregaResumen;
      dirigente?: { id: string; nombreCompleto: string };
    };

export async function listarEntregasMaterialAbiertas(): Promise<
  Array<EventoEntregaResumen & { fechaInicio: Date; fechaFin: Date }>
> {
  return prisma.eventoEntregaMaterial.findMany({
    where: { estado: "ABIERTO" },
    orderBy: [{ abiertoAt: "desc" }, { createdAt: "desc" }],
    select: { id: true, titulo: true, fechaInicio: true, fechaFin: true },
  });
}

export const MENSAJE_SIN_ESCANEO_MATERIAL =
  "Este dirigente aún no fue escaneado en la entrega de material. Sin ese escaneo no puede registrar acciones de difusión.";

export async function escaneoEntregaMaterialVigente(dirigenteId: string): Promise<{
  escaneado: boolean;
  evento: EventoEntregaResumen | null;
}> {
  const vigentes = await listarEntregasMaterialVigentes();
  const evento = vigentes[0] ?? null;
  if (!evento) return { escaneado: false, evento: null };

  const registro = await prisma.registroEntregaMaterial.findFirst({
    where: { dirigenteId, eventoId: { in: vigentes.map((item) => item.id) } },
    select: { eventoId: true },
  });
  const eventoEscaneado = registro
    ? (vigentes.find((item) => item.id === registro.eventoId) ?? evento)
    : null;
  return { escaneado: Boolean(registro), evento: eventoEscaneado ?? evento };
}

export async function listarEntregasMaterialVigentes(): Promise<EventoEntregaResumen[]> {
  const abiertos = await listarEntregasMaterialAbiertas();
  return abiertos
    .filter((evento) => vigenciaEntregaMaterialActiva(evento.fechaInicio, evento.fechaFin))
    .map(({ id, titulo }) => ({ id, titulo }));
}

export async function estadoEntregaMaterial(): Promise<EstadoEntregaMaterial> {
  const abiertos = await listarEntregasMaterialAbiertas();
  const vigentes = abiertos
    .filter((evento) => vigenciaEntregaMaterialActiva(evento.fechaInicio, evento.fechaFin))
    .map(({ id, titulo }) => ({ id, titulo }));

  if (vigentes.length > 0) {
    return {
      abierto: true,
      eventos: vigentes,
      evento: vigentes.length === 1 ? vigentes[0]! : null,
      mensaje:
        vigentes.length > 1
          ? "Hay varias entregas de material abiertas. El operador debe elegir en cuál escanear."
          : null,
    };
  }

  const fuera = abiertos[0];
  if (fuera) {
    return {
      abierto: false,
      eventos: [],
      evento: { id: fuera.id, titulo: fuera.titulo },
      mensaje: mensajeFueraVigencia(fuera.titulo),
    };
  }

  const cerrado = await prisma.eventoEntregaMaterial.findFirst({
    where: { estado: "CERRADO" },
    orderBy: [{ cerradoAt: "desc" }, { createdAt: "desc" }],
    select: { id: true, titulo: true },
  });

  if (cerrado) {
    return {
      abierto: false,
      eventos: [],
      evento: cerrado,
      mensaje: `Entrega de material cerrada: ${cerrado.titulo}`,
    };
  }

  return { abierto: false, evento: null, eventos: [], mensaje: MENSAJE_SIN_ENTREGA_ABIERTA };
}

export function cantidadMaterialValida(cantidad: number | undefined): cantidad is number {
  return (
    typeof cantidad === "number" &&
    Number.isInteger(cantidad) &&
    cantidad >= 1 &&
    cantidad <= CANTIDAD_MATERIAL_MAX
  );
}

export async function procesarEscaneoMaterial(input: {
  raw: string;
  eventoId?: string;
  registradoPorId?: string | null;
  cantidad?: number;
  req?: Request;
}): Promise<ResultadoEscaneoMaterial> {
  const codigoQr = codigoQrDesdeTextoQr(input.raw);
  if (!codigoQr) {
    return { ok: false, status: 404, codigo: "QR_INVALIDO", mensaje: MENSAJE_QR_INVALIDO };
  }

  const dirigente = await prisma.dirigente.findUnique({ where: { codigoQr } });
  if (!dirigente || !dirigente.activo || dirigente.status !== "ACTIVO") {
    return { ok: false, status: 404, codigo: "QR_INVALIDO", mensaje: MENSAJE_QR_INVALIDO };
  }

  const dirigenteResumen = {
    id: dirigente.id,
    nombreCompleto: nombreCompleto(dirigente),
  };

  let evento = input.eventoId
    ? await prisma.eventoEntregaMaterial.findUnique({ where: { id: input.eventoId } })
    : null;

  if (input.eventoId) {
    if (!evento) return { ok: false, status: 404, codigo: "QR_INVALIDO", mensaje: MENSAJE_QR_INVALIDO };
    if (evento.estado !== "ABIERTO") {
      return {
        ok: false,
        status: 400,
        codigo: "ENTREGA_CERRADA",
        mensaje: `Entrega de material cerrada: ${evento.titulo}`,
        evento: { id: evento.id, titulo: evento.titulo },
      };
    }
    if (!vigenciaEntregaMaterialActiva(evento.fechaInicio, evento.fechaFin)) {
      return {
        ok: false,
        status: 400,
        codigo: "ENTREGA_CERRADA",
        mensaje: mensajeFueraVigencia(evento.titulo),
        evento: { id: evento.id, titulo: evento.titulo },
      };
    }
  } else {
    const abiertos = await prisma.eventoEntregaMaterial.findMany({
      where: { estado: "ABIERTO" },
      orderBy: [{ abiertoAt: "desc" }, { createdAt: "desc" }],
    });
    const vigentes = abiertos.filter((e) => vigenciaEntregaMaterialActiva(e.fechaInicio, e.fechaFin));
    if (vigentes.length === 0) {
      const estado = await estadoEntregaMaterial();
      return {
        ok: false,
        status: 400,
        codigo: "ENTREGA_CERRADA",
        mensaje: estado.mensaje ?? MENSAJE_SIN_ENTREGA_ABIERTA,
        evento: estado.evento ?? undefined,
      };
    }

    const participaciones = await prisma.eventoEntregaMaterialDirigente.findMany({
      where: {
        dirigenteId: dirigente.id,
        eventoId: { in: vigentes.map((e) => e.id) },
      },
    });
    const idsParticipa = new Set(participaciones.map((p) => p.eventoId));
    evento = vigentes.find((e) => idsParticipa.has(e.id)) ?? null;
    if (!evento) {
      return {
        ok: false,
        status: 404,
        codigo: "NO_CONVOCADO",
        mensaje: MENSAJE_NO_CONVOCADO,
        dirigente: dirigenteResumen,
      };
    }
  }

  const convocado = await prisma.eventoEntregaMaterialDirigente.findUnique({
    where: { eventoId_dirigenteId: { eventoId: evento.id, dirigenteId: dirigente.id } },
  });
  if (!convocado) {
    return {
      ok: false,
      status: 404,
      codigo: "NO_CONVOCADO",
      mensaje: MENSAJE_NO_CONVOCADO,
      evento: { id: evento.id, titulo: evento.titulo },
      dirigente: dirigenteResumen,
    };
  }

  const existente = await prisma.registroEntregaMaterial.findUnique({
    where: { eventoId_dirigenteId: { eventoId: evento.id, dirigenteId: dirigente.id } },
  });
  if (existente) {
    return {
      ok: false,
      status: 409,
      codigo: "MATERIAL_DUPLICADO",
      mensaje: MENSAJE_MATERIAL_DUPLICADO,
      evento: { id: evento.id, titulo: evento.titulo },
      dirigente: dirigenteResumen,
    };
  }

  const asignaciones = await prisma.asignacionMaterialEntrega.findMany({
    where: { eventoId: evento.id, dirigenteId: dirigente.id },
  });
  if (asignaciones.length === 0) {
    return {
      ok: false,
      status: 400,
      codigo: "NO_CONVOCADO",
      mensaje: "No hay material asignado para este dirigente",
      evento: { id: evento.id, titulo: evento.titulo },
      dirigente: dirigenteResumen,
    };
  }

  if (!cantidadMaterialValida(input.cantidad)) {
    return {
      ok: false,
      status: 400,
      codigo: "CANTIDAD_INVALIDA",
      mensaje: MENSAJE_CANTIDAD_MATERIAL,
      evento: { id: evento.id, titulo: evento.titulo },
      dirigente: dirigenteResumen,
    };
  }
  const cantidadEntregada = input.cantidad;

  try {
    const registro = await prisma.registroEntregaMaterial.create({
      data: {
        eventoId: evento.id,
        dirigenteId: dirigente.id,
        registradoPorId: input.registradoPorId ?? null,
        lineas: {
          create: asignaciones.map((a) => ({
            descripcion: a.descripcion,
            fotoUrl: a.fotoUrl,
            cantidad: cantidadEntregada,
          })),
        },
      },
      include: {
        dirigente: {
          select: {
            id: true,
            nombre: true,
            primerApellido: true,
            segundoApellido: true,
            tipo: true,
            colonia: true,
            seccionElectoral: true,
          },
        },
        registradoPor: { select: { id: true, username: true } },
      },
    });

    void registrarAuditoria(input.req, {
      accion: "CREATE",
      entidad: "RegistroEntregaMaterial",
      entidadId: registro.id,
      entidadLabel: nombreCompleto(registro.dirigente),
      dirigenteId: registro.dirigente.id,
      despues: {
        eventoId: evento.id,
        eventoTitulo: evento.titulo,
        lineas: asignaciones.length,
        cantidad: cantidadEntregada,
        origen: input.eventoId ? "pase_lista" : "camara_qr",
      },
    }).catch((err) => console.error("[audit][material-escaneo]", err));

    return {
      ok: true,
      status: 201,
      codigo: "MATERIAL_ENTREGADO",
      mensaje: MENSAJE_MATERIAL_ENTREGADO,
      evento: { id: evento.id, titulo: evento.titulo },
      dirigente: {
        id: registro.dirigente.id,
        nombreCompleto: nombreCompleto(registro.dirigente),
        tipo: registro.dirigente.tipo,
        colonia: registro.dirigente.colonia,
        seccionElectoral: registro.dirigente.seccionElectoral,
      },
      registradoAt: registro.registradoAt.toISOString(),
      cantidad: cantidadEntregada,
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return {
        ok: false,
        status: 409,
        codigo: "MATERIAL_DUPLICADO",
        mensaje: MENSAJE_MATERIAL_DUPLICADO,
        evento: { id: evento.id, titulo: evento.titulo },
        dirigente: dirigenteResumen,
      };
    }
    throw error;
  }
}

export function cuerpoRespuestaEscaneoMaterial(resultado: ResultadoEscaneoMaterial) {
  if (resultado.ok) {
    return {
      mensaje: resultado.mensaje,
      codigo: resultado.codigo,
      evento: resultado.evento,
      dirigente: resultado.dirigente,
      registradoAt: resultado.registradoAt,
      cantidad: resultado.cantidad,
    };
  }
  return {
    error: resultado.mensaje,
    mensaje: resultado.mensaje,
    codigo: resultado.codigo,
    evento: resultado.evento,
    dirigente: resultado.dirigente,
  };
}

export async function manejarEstadoEntregaMaterialHttp(_req: Request, res: Response) {
  try {
    res.json(await estadoEntregaMaterial());
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al consultar entrega de material" });
  }
}

export async function manejarEscaneoMaterialHttp(req: Request, res: Response) {
  try {
    const abiertos = await listarEntregasMaterialVigentes();
    if (abiertos.length === 0) {
      const estado = await estadoEntregaMaterial();
      res.status(400).json({
        error: estado.mensaje ?? MENSAJE_SIN_ENTREGA_ABIERTA,
        mensaje: estado.mensaje ?? MENSAJE_SIN_ENTREGA_ABIERTA,
        codigo: "ENTREGA_CERRADA",
        evento: estado.evento,
        eventos: [],
      });
      return;
    }

    const eventoIdBody = eventoIdDesdeEscaneo(req);
    let eventoId: string;
    if (eventoIdBody) {
      if (!abiertos.some((evento) => evento.id === eventoIdBody)) {
        res.status(400).json({
          error: "La entrega seleccionada no está abierta",
          mensaje: "La entrega seleccionada no está abierta",
          codigo: "ENTREGA_CERRADA",
          eventos: abiertos,
        });
        return;
      }
      eventoId = eventoIdBody;
    } else if (abiertos.length === 1) {
      eventoId = abiertos[0]!.id;
    } else {
      res.status(400).json({
        error: "Hay varias entregas de material abiertas. Selecciona en cuál quieres registrar el escaneo.",
        mensaje: "Hay varias entregas de material abiertas. Selecciona en cuál quieres registrar el escaneo.",
        codigo: "ENTREGA_CERRADA",
        eventos: abiertos,
      });
      return;
    }

    const eventoRef = abiertos.find((evento) => evento.id === eventoId);

    const operador = await usuarioPaseListaPorClave(claveDesdeEscaneo(req));
    if (!operador) {
      res.status(403).json({
        error: MENSAJE_CLAVE_INCORRECTA,
        mensaje: MENSAJE_CLAVE_INCORRECTA,
        codigo: "CLAVE_INCORRECTA",
        evento: eventoRef ?? null,
      });
      return;
    }

    const resultado = await procesarEscaneoMaterial({
      raw: rawCodigoDesdeEscaneo(req),
      eventoId,
      registradoPorId: operador.id,
      cantidad: cantidadMovilizacionDesdeCuerpo(req.body),
      req,
    });
    res.status(resultado.status).json(cuerpoRespuestaEscaneoMaterial(resultado));
  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: "Error al registrar entrega",
      mensaje: "Error al registrar entrega",
    });
  }
}
