import * as XLSX from "xlsx";
import type { DirigenteAsistenciaResumen, FaltaAsistenciaFecha } from "@/lib/asistencia";
import { etiquetaFiltroFecha, ESTADO_EVENTO_LABEL, TIPO_OPERACION_EVENTO_LABEL } from "@/lib/asistencia";
import { TIPO_DIRIGENTE_LABEL, type TipoDirigente } from "@/lib/dirigentes";
import { distritoLocalDeSeccion } from "@/lib/secciones-electorales";

function fechaArchivo() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function etiquetaTipo(tipo: string) {
  return TIPO_DIRIGENTE_LABEL[tipo as TipoDirigente] ?? tipo;
}

export function etiquetaDistritoExcel(d: { distritoLocal?: number | null; seccionElectoral: string }) {
  const distrito = d.distritoLocal ?? distritoLocalDeSeccion(d.seccionElectoral);
  return distrito != null ? `Distrito local ${distrito}` : "";
}

export function exportarDashboardAsistenciaExcel(
  filas: DirigenteAsistenciaResumen[],
  totales?: { eventos: number; asistencias: number; faltas: number },
) {
  const datos = filas.map((d) => ({
    Dirigente: d.nombreCompleto,
    "Tipo de dirigente": etiquetaTipo(d.tipo),
    Distrito: etiquetaDistritoExcel(d),
    Colonia: d.colonia,
    "Sección electoral": d.seccionElectoral,
    "Eventos elegibles": d.eventosElegibles,
    Asistencias: d.asistencias,
    Faltas: d.faltas,
  }));

  if (totales && filas.length > 0) {
    datos.push({
      Dirigente: "TOTAL",
      "Tipo de dirigente": "",
      Distrito: "",
      Colonia: "",
      "Sección electoral": "",
      "Eventos elegibles": totales.eventos,
      Asistencias: totales.asistencias,
      Faltas: totales.faltas,
    });
  }

  const hoja = XLSX.utils.json_to_sheet(datos);
  hoja["!cols"] = [
    { wch: 32 },
    { wch: 28 },
    { wch: 18 },
    { wch: 28 },
    { wch: 10 },
    { wch: 18 },
    { wch: 12 },
    { wch: 10 },
  ];

  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, "Asistencia");
  XLSX.writeFile(libro, `asistencia-dirigentes-${fechaArchivo()}.xlsx`);
}

export function exportarFaltasFechaExcel(fecha: string, filas: FaltaAsistenciaFecha[]) {
  const datos = filas.map((d) => ({
    Dirigente: d.nombreCompleto,
    "Tipo de dirigente": etiquetaTipo(d.tipo),
    Distrito: etiquetaDistritoExcel(d),
    Colonia: d.colonia,
    "Sección electoral": d.seccionElectoral,
    "Eventos sin asistencia": d.eventos.join("; "),
  }));

  const hoja = XLSX.utils.json_to_sheet(datos);
  hoja["!cols"] = [{ wch: 36 }, { wch: 28 }, { wch: 18 }, { wch: 28 }, { wch: 12 }, { wch: 48 }];

  const libro = XLSX.utils.book_new();
  const nombreHoja = etiquetaFiltroFecha(fecha).slice(0, 31);
  XLSX.utils.book_append_sheet(libro, hoja, nombreHoja);
  XLSX.writeFile(libro, `faltas-${fecha}-${fechaArchivo()}.xlsx`);
}

export function exportarNoAsistieronEventoExcel(
  tituloEvento: string,
  filas: {
    nombreCompleto: string;
    tipo: string;
    colonia: string;
    seccionElectoral: string;
    distritoLocal?: number | null;
  }[],
  meta?: { tipoOperacion?: keyof typeof TIPO_OPERACION_EVENTO_LABEL; estado?: keyof typeof ESTADO_EVENTO_LABEL },
) {
  const tipoEvento = meta?.tipoOperacion ? TIPO_OPERACION_EVENTO_LABEL[meta.tipoOperacion] : "";
  const estado = meta?.estado ? ESTADO_EVENTO_LABEL[meta.estado] : "";
  const datos = filas.map((d) => ({
    Evento: tituloEvento,
    "Tipo de evento": tipoEvento,
    Estado: estado,
    Dirigente: d.nombreCompleto,
    "Tipo de dirigente": etiquetaTipo(d.tipo),
    Distrito: etiquetaDistritoExcel(d),
    Colonia: d.colonia,
    "Sección electoral": d.seccionElectoral,
  }));

  const hoja = XLSX.utils.json_to_sheet(datos);
  hoja["!cols"] = [
    { wch: 28 },
    { wch: 16 },
    { wch: 14 },
    { wch: 36 },
    { wch: 28 },
    { wch: 18 },
    { wch: 28 },
    { wch: 12 },
  ];

  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, "No asistieron");
  const slug = tituloEvento.replace(/[^\wáéíóúñÁÉÍÓÚÑ]+/gi, "-").slice(0, 40);
  XLSX.writeFile(libro, `no-asistieron-${slug}-${fechaArchivo()}.xlsx`);
}
