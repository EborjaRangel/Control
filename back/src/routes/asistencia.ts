import { Router } from "express";
import { ValidationError } from "yup";
import { prisma } from "../lib/prisma.js";
import {
  isAsistenciaRol,
  isConvocatoriaRol,
  requireAdmin,
  requireAsistenciaOrStaff,
  requireAuth,
  requireEventosAsistenciaRead,
  requireStaff,
} from "../lib/auth.js";
import { compararDirigentePorApellidosNombre, nombreCompleto } from "../lib/dirigentes.js";
import {
  cantidadMovilizacionDesdeCuerpo,
  cuerpoRespuestaEscaneo,
  habilitarUsuariosPaseLista,
  inhabilitarUsuariosPaseListaSiSinEventosAbiertos,
  procesarEscaneoAsistencia,
  rawCodigoDesdeEscaneo,
} from "../lib/escanear-asistencia.js";
import {
  buscarRecordDirigentesOrganizacionEnEvento,
  detalleAsistenciaDirigente,
  distritoDeDirigente,
  enriquecerEvento,
  esFechaIso,
  faltasAsistenciaPorFecha,
  filtroDirigentesElegibles,
  obtenerEvento,
  resumenAsistenciaDirigentes,
  vaciarRegistrosEventoAsistencia,
} from "../lib/eventos-asistencia.js";
import { validarCodigoCierreEventoAsistencia } from "../lib/codigo-cierre-evento-asistencia.js";
import {
  actualizarCantidadRegistroAsistencia,
  eliminarRegistroAsistencia,
  validarCantidadMovilizacion,
} from "../lib/registro-asistencia-admin.js";
import { eventoCreateSchema } from "../lib/validation-asistencia.js";
import {
  registrarAuditoria,
  snapshotEventoAsistencia,
} from "../lib/audit.js";

const router = Router();

router.use(requireAuth);

function paramId(value: string | string[]) {
  return Array.isArray(value) ? value[0] : value;
}

router.get("/dirigente/:codigoQr", requireAsistenciaOrStaff, async (req, res) => {
  try {
    const codigoQr = paramId(req.params.codigoQr).trim();
    if (!codigoQr) {
      res.status(400).json({ error: "Código QR requerido" });
      return;
    }

    const dirigente = await prisma.dirigente.findUnique({
      where: { codigoQr },
      include: { unidadTerritorial: true },
    });

    if (!dirigente) {
      res.status(404).json({ error: "Código QR no válido o dirigente no encontrado" });
      return;
    }

    res.json({
      id: dirigente.id,
      codigoQr: dirigente.codigoQr,
      nombre: dirigente.nombre,
      primerApellido: dirigente.primerApellido,
      segundoApellido: dirigente.segundoApellido,
      nombreCompleto: nombreCompleto(dirigente),
      fechaNacimiento: dirigente.fechaNacimiento.toISOString().slice(0, 10),
      tipo: dirigente.tipo,
      colonia: dirigente.colonia,
      seccionElectoral: dirigente.seccionElectoral,
      activo: dirigente.activo,
      fotoUrl: dirigente.fotoUrl,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al verificar código QR" });
  }
});

router.get("/eventos", requireEventosAsistenciaRead, async (req, res) => {
  try {
    const rolLimitado = isAsistenciaRol(req.user?.rol) || isConvocatoriaRol(req.user?.rol);
    const soloActivos = rolLimitado || req.query.activos === "true";
    const cerrados = !rolLimitado && req.query.cerrados === "true";

    const eventos = await prisma.eventoAsistencia.findMany({
      where: soloActivos
        ? { estado: { in: ["PROGRAMADO", "ABIERTO"] } }
        : cerrados
          ? { estado: "CERRADO" }
          : undefined,
      include: {
        unidadTerritorial: true,
        _count: { select: { asistencias: true } },
      },
      orderBy: [{ fecha: "desc" }, { hora: "desc" }],
    });

    const enriched = await Promise.all(eventos.map((e) => enriquecerEvento(e)));
    res.json(enriched);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al listar eventos" });
  }
});

router.post("/eventos", requireStaff, async (req, res) => {
  try {
    const data = await eventoCreateSchema.validate(req.body, {
      abortEarly: false,
      stripUnknown: true,
    });

    if (data.alcance === "UNIDAD_TERRITORIAL" && data.unidadTerritorialId) {
      const ut = await prisma.unidadTerritorial.findUnique({
        where: { id: data.unidadTerritorialId },
      });
      if (!ut) {
        res.status(400).json({ error: "Unidad territorial no encontrada" });
        return;
      }
    }

    const evento = await prisma.eventoAsistencia.create({
      data: {
        tipoOperacion: data.tipoOperacion as import("../generated/prisma/client.js").TipoOperacionEventoAsistencia,
        titulo: data.titulo,
        fecha: new Date(data.fecha),
        hora: data.hora,
        lugar: data.lugar,
        alcance: data.alcance,
        colonia: data.alcance === "COLONIA" ? data.colonia! : null,
        seccionElectoral: data.alcance === "SECCION" ? data.seccionElectoral! : null,
        unidadTerritorialId:
          data.alcance === "UNIDAD_TERRITORIAL" ? data.unidadTerritorialId! : null,
        distritoLocal: data.alcance === "DISTRITO" ? (data.distritoLocal ?? null) : null,
        tipoDirigente: null,
        tiposDirigente: data.tiposDirigente as import("../generated/prisma/client.js").TipoDirigente[],
        creadoPorId: req.user!.sub,
      },
      include: {
        unidadTerritorial: true,
        _count: { select: { asistencias: true } },
      },
    });

    await registrarAuditoria(req, {
      accion: "CREATE",
      entidad: "EventoAsistencia",
      entidadId: evento.id,
      entidadLabel: evento.titulo,
      despues: snapshotEventoAsistencia(evento),
    });

    res.status(201).json(await enriquecerEvento(evento));
  } catch (error) {
    if (error instanceof ValidationError) {
      res.status(400).json({ error: "Datos inválidos", detalles: error.errors });
      return;
    }
    console.error(error);
    res.status(500).json({ error: "Error al crear evento" });
  }
});

router.get("/eventos/:id", requireEventosAsistenciaRead, async (req, res) => {
  try {
    const id = paramId(req.params.id);
    const evento = await obtenerEvento(id);
    if (!evento) {
      res.status(404).json({ error: "Evento no encontrado" });
      return;
    }
    res.json(await enriquecerEvento(evento));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al cargar evento" });
  }
});

router.get("/eventos/:id/consulta-organizacion", requireAsistenciaOrStaff, async (req, res) => {
  try {
    const id = paramId(req.params.id);
    const buscar = typeof req.query.buscar === "string" ? req.query.buscar.trim() : "";
    const evento = await obtenerEvento(id);
    if (!evento) {
      res.status(404).json({ error: "Evento no encontrado" });
      return;
    }
    const resultados = await buscarRecordDirigentesOrganizacionEnEvento(evento, buscar);
    res.json({ resultados });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al consultar dirigente" });
  }
});

router.get("/eventos/:id/pase", requireAsistenciaOrStaff, async (req, res) => {
  try {
    const id = paramId(req.params.id);
    const evento = await obtenerEvento(id);
    if (!evento) {
      res.status(404).json({ error: "Evento no encontrado" });
      return;
    }

    const [elegibles, registros] = await Promise.all([
      prisma.dirigente.findMany({
        where: filtroDirigentesElegibles(evento),
        select: {
          id: true,
          nombre: true,
          primerApellido: true,
          segundoApellido: true,
          tipo: true,
          colonia: true,
          seccionElectoral: true,
          distritoLocal: true,
          codigoQr: true,
        },
        orderBy: [{ primerApellido: "asc" }, { segundoApellido: "asc" }, { nombre: "asc" }],
      }),
      prisma.registroAsistencia.findMany({
        where: { eventoId: id },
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
              distritoLocal: true,
            },
          },
          registradoPor: {
            select: { id: true, username: true, rol: true },
          },
        },
        orderBy: { registradoAt: "desc" },
      }),
    ]);

    const totalPorDirigente = new Map<string, number>();
    const ultimoPorDirigente = new Map<
      string,
      {
        registradoAt: Date;
        registradoPor: {
          id: string;
          username: string;
          rol: string;
        } | null;
      }
    >();
    for (const r of registros) {
      const prev = totalPorDirigente.get(r.dirigenteId) ?? 0;
      totalPorDirigente.set(r.dirigenteId, prev + (r.cantidad ?? 1));
      const anterior = ultimoPorDirigente.get(r.dirigenteId);
      if (!anterior || r.registradoAt >= anterior.registradoAt) {
        ultimoPorDirigente.set(r.dirigenteId, {
          registradoAt: r.registradoAt,
          registradoPor: r.registradoPor
            ? {
                id: r.registradoPor.id,
                username: r.registradoPor.username,
                rol: r.registradoPor.rol,
              }
            : null,
        });
      }
    }

    const listaOrdenada = [...elegibles].sort(compararDirigentePorApellidosNombre);

    res.json({
      evento: await enriquecerEvento(evento),
      lista: listaOrdenada.map((d) => {
        const totalMov = totalPorDirigente.get(d.id) ?? 0;
        const ultimo = ultimoPorDirigente.get(d.id);
        return {
          id: d.id,
          nombreCompleto: nombreCompleto(d),
          tipo: d.tipo,
          colonia: d.colonia,
          seccionElectoral: d.seccionElectoral,
          distritoLocal: distritoDeDirigente(d),
          codigoQr: d.codigoQr,
          asistio: evento.tipoOperacion === "MOVILIZACION" ? totalMov > 0 : Boolean(ultimo),
          totalMovilizados: evento.tipoOperacion === "MOVILIZACION" ? totalMov : null,
          registradoAt: ultimo?.registradoAt.toISOString() ?? null,
          registradoPor: ultimo?.registradoPor ?? null,
        };
      }),
      registros: registros.map((r) => ({
        id: r.id,
        cantidad: r.cantidad,
        registradoAt: r.registradoAt.toISOString(),
        registradoPor: r.registradoPor
          ? {
              id: r.registradoPor.id,
              username: r.registradoPor.username,
              rol: r.registradoPor.rol,
            }
          : null,
        dirigente: {
          id: r.dirigente.id,
          nombreCompleto: nombreCompleto(r.dirigente),
          tipo: r.dirigente.tipo,
          colonia: r.dirigente.colonia,
          seccionElectoral: r.dirigente.seccionElectoral,
          distritoLocal: distritoDeDirigente(r.dirigente),
        },
      })),
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al cargar pase de lista" });
  }
});

router.post("/eventos/:id/abrir", requireStaff, async (req, res) => {
  try {
    const id = paramId(req.params.id);
    const evento = await obtenerEvento(id);
    if (!evento) {
      res.status(404).json({ error: "Evento no encontrado" });
      return;
    }
    if (evento.estado === "ABIERTO") {
      res.status(400).json({ error: "El pase de lista ya está abierto" });
      return;
    }
    if (evento.estado === "CERRADO") {
      res.status(400).json({ error: "El evento ya fue cerrado y no se puede reabrir" });
      return;
    }

    const updated = await prisma.eventoAsistencia.update({
      where: { id },
      data: { estado: "ABIERTO", abiertoAt: new Date() },
      include: {
        unidadTerritorial: true,
        _count: { select: { asistencias: true } },
      },
    });

    await registrarAuditoria(req, {
      accion: "STATE_CHANGE",
      entidad: "EventoAsistencia",
      entidadId: id,
      entidadLabel: evento.titulo,
      antes: snapshotEventoAsistencia(evento),
      despues: snapshotEventoAsistencia(updated),
      metadata: { accion: "abrir_pase" },
    });

    res.json(await enriquecerEvento(updated));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al abrir pase de lista" });
  }
});

router.post("/eventos/:id/vaciar-registros", requireStaff, async (req, res) => {
  try {
    const id = paramId(req.params.id);
    const codigoCierre =
      typeof req.body?.codigoCierre === "string" ? req.body.codigoCierre : "";
    if (!validarCodigoCierreEventoAsistencia(codigoCierre)) {
      res.status(403).json({
        error:
          "Solo el developer puede autorizar esta acción con el código. Código incorrecto o no configurado en el servidor.",
      });
      return;
    }

    const resultado = await vaciarRegistrosEventoAsistencia(id);
    if (!resultado.ok) {
      res.status(resultado.status).json({ error: resultado.error });
      return;
    }

    await registrarAuditoria(req, {
      accion: "DELETE",
      entidad: "RegistroAsistencia",
      entidadId: id,
      entidadLabel: resultado.evento.titulo,
      metadata: {
        accion: "vaciar_registros_evento",
        eliminados: resultado.eliminados,
        registrosAntes: resultado.registrosAntes,
        eventoEstado: resultado.evento.estado,
      },
    });

    const evento = await enriquecerEvento(
      await prisma.eventoAsistencia.findUniqueOrThrow({
        where: { id },
        include: { unidadTerritorial: true, _count: { select: { asistencias: true } } },
      }),
    );

    res.json({
      ok: true,
      eliminados: resultado.eliminados,
      registrosAntes: resultado.registrosAntes,
      evento,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al vaciar registros del evento" });
  }
});

router.post("/eventos/:id/cerrar", requireStaff, async (req, res) => {
  try {
    const id = paramId(req.params.id);
    const codigoCierre =
      typeof req.body?.codigoCierre === "string" ? req.body.codigoCierre : "";
    if (!validarCodigoCierreEventoAsistencia(codigoCierre)) {
      res.status(403).json({
        error:
          "Solo el developer puede autorizar el cierre con el código. Código incorrecto o no configurado en el servidor.",
      });
      return;
    }

    const evento = await obtenerEvento(id);
    if (!evento) {
      res.status(404).json({ error: "Evento no encontrado" });
      return;
    }
    if (evento.estado === "CERRADO") {
      res.status(400).json({ error: "El pase de lista ya está cerrado" });
      return;
    }
    if (evento.estado === "PROGRAMADO") {
      res.status(400).json({ error: "Debes abrir el pase de lista antes de cerrarlo" });
      return;
    }

    const updated = await prisma.eventoAsistencia.update({
      where: { id },
      data: { estado: "CERRADO", cerradoAt: new Date() },
      include: {
        unidadTerritorial: true,
        _count: { select: { asistencias: true } },
      },
    });

    await inhabilitarUsuariosPaseListaSiSinEventosAbiertos();

    await registrarAuditoria(req, {
      accion: "STATE_CHANGE",
      entidad: "EventoAsistencia",
      entidadId: id,
      entidadLabel: evento.titulo,
      antes: snapshotEventoAsistencia(evento),
      despues: snapshotEventoAsistencia(updated),
      metadata: { accion: "cerrar_pase" },
    });

    res.json(await enriquecerEvento(updated));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al cerrar pase de lista" });
  }
});

router.post("/eventos/:id/reabrir", requireStaff, async (req, res) => {
  try {
    const id = paramId(req.params.id);
    const codigoCierre =
      typeof req.body?.codigoCierre === "string" ? req.body.codigoCierre : "";
    if (!validarCodigoCierreEventoAsistencia(codigoCierre)) {
      res.status(403).json({
        error:
          "Solo el developer puede autorizar esta acción con el código. Código incorrecto o no configurado en el servidor.",
      });
      return;
    }

    const evento = await obtenerEvento(id);
    if (!evento) {
      res.status(404).json({ error: "Evento no encontrado" });
      return;
    }
    if (evento.estado !== "CERRADO") {
      res.status(400).json({ error: "Solo se puede reabrir un evento cerrado" });
      return;
    }

    const updated = await prisma.eventoAsistencia.update({
      where: { id },
      data: { estado: "ABIERTO", abiertoAt: new Date(), cerradoAt: null },
      include: {
        unidadTerritorial: true,
        _count: { select: { asistencias: true } },
      },
    });

    await habilitarUsuariosPaseLista();

    await registrarAuditoria(req, {
      accion: "STATE_CHANGE",
      entidad: "EventoAsistencia",
      entidadId: id,
      entidadLabel: evento.titulo,
      antes: snapshotEventoAsistencia(evento),
      despues: snapshotEventoAsistencia(updated),
      metadata: { accion: "reabrir_pase", registrosConservados: updated._count.asistencias },
    });

    res.json(await enriquecerEvento(updated));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al reabrir el evento" });
  }
});

router.patch("/registros/:registroId", requireAdmin, async (req, res) => {
  try {
    const registroId = paramId(req.params.registroId);
    const cantidad = validarCantidadMovilizacion(
      (req.body as { cantidad?: unknown })?.cantidad,
    );
    if (cantidad == null) {
      res.status(400).json({
        error: "Cantidad inválida (entero entre 1 y 100000)",
      });
      return;
    }

    const resultado = await actualizarCantidadRegistroAsistencia(registroId, cantidad, req);
    if (!resultado.ok) {
      res.status(resultado.status).json({ error: resultado.error });
      return;
    }

    res.json({
      id: resultado.registro.id,
      cantidad: resultado.registro.cantidad,
      registradoAt: resultado.registro.registradoAt.toISOString(),
      totalMovilizadosDirigente: resultado.totalMovilizadosDirigente,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al actualizar registro" });
  }
});

router.delete("/registros/:registroId", requireAdmin, async (req, res) => {
  try {
    const registroId = paramId(req.params.registroId);
    const resultado = await eliminarRegistroAsistencia(registroId, req);
    if (!resultado.ok) {
      res.status(resultado.status).json({ error: resultado.error });
      return;
    }
    res.json({ ok: true, eventoId: resultado.eventoId });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al eliminar registro" });
  }
});

router.post("/eventos/:id/registrar", requireAsistenciaOrStaff, async (req, res) => {
  try {
    const id = paramId(req.params.id);
    const evento = await obtenerEvento(id);
    const cantidad =
      evento?.tipoOperacion === "MOVILIZACION" ? cantidadMovilizacionDesdeCuerpo(req.body) : undefined;
    const resultado = await procesarEscaneoAsistencia({
      raw: rawCodigoDesdeEscaneo(req),
      eventoId: id,
      registradoPorId: req.user?.sub ?? null,
      cantidad,
      req,
    });
    res.status(resultado.status).json(cuerpoRespuestaEscaneo(resultado));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al registrar asistencia" });
  }
});

router.get("/dashboard/dirigentes", requireStaff, async (_req, res) => {
  try {
    const resumen = await resumenAsistenciaDirigentes();
    res.json(resumen);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al cargar dashboard" });
  }
});

router.get("/dashboard/faltas", requireStaff, async (req, res) => {
  try {
    const fecha = typeof req.query.fecha === "string" ? req.query.fecha.trim() : "";
    if (!esFechaIso(fecha)) {
      res.status(400).json({ error: "Fecha inválida. Usa AAAA-MM-DD." });
      return;
    }
    const faltas = await faltasAsistenciaPorFecha(fecha);
    res.json(faltas);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al cargar faltas" });
  }
});

router.get("/dashboard/dirigentes/:id", requireStaff, async (req, res) => {
  try {
    const id = paramId(req.params.id);
    const detalle = await detalleAsistenciaDirigente(id);
    if (!detalle) {
      res.status(404).json({ error: "Dirigente no encontrado" });
      return;
    }
    res.json(detalle);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al cargar detalle" });
  }
});

export default router;
