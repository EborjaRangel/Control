export type EstadoEvento = "PROGRAMADO" | "ABIERTO" | "CERRADO";
export type TipoOperacionEventoAsistencia = "PASE_LISTA" | "MOVILIZACION";
export type AlcanceEvento =
  | "COLONIA"
  | "SECCION"
  | "UNIDAD_TERRITORIAL"
  | "DISTRITO"
  | "TIPO_DIRIGENTE"
  | "TODOS";

export type EventoAsistenciaDTO = {
  id: string;
  titulo: string;
  fecha: string;
  hora: string;
  lugar: string;
  tipoOperacion: TipoOperacionEventoAsistencia;
  alcance: AlcanceEvento;
  colonia: string | null;
  seccionElectoral: string | null;
  unidadTerritorial: {
    id: string;
    clave: string;
    nombre: string;
    tipoUt: string | null;
  } | null;
  distritoLocal: number | null;
  tipoDirigente: string | null;
  tiposDirigente: string[];
  alcanceLabel: string;
  estado: EstadoEvento;
  abiertoAt: string | null;
  cerradoAt: string | null;
  totalAsistencias: number | null;
  totalPersonasMovilizadas?: number | null;
  totalElegibles?: number;
  totalFaltas?: number | null;
  createdAt: string;
  updatedAt: string;
};

export type DirigenteAsistenciaResumen = {
  id: string;
  nombreCompleto: string;
  tipo: string;
  colonia: string;
  seccionElectoral: string;
  distritoLocal: number | null;
  eventosElegibles: number;
  asistencias: number;
  faltas: number;
};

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

export type PaseListaResponse = {
  evento: EventoAsistenciaDTO;
  lista: {
    id: string;
    nombreCompleto: string;
    tipo: string;
    colonia: string;
    seccionElectoral: string;
    distritoLocal?: number | null;
    codigoQr: string;
    asistio: boolean;
    totalMovilizados?: number | null;
    registradoAt: string | null;
    registradoPor: {
      id: string;
      username: string;
      rol: string;
    } | null;
  }[];
  registros: {
    id: string;
    cantidad: number;
    registradoAt: string;
    registradoPor: {
      id: string;
      username: string;
      rol: string;
    } | null;
    dirigente: {
      id: string;
      nombreCompleto: string;
      tipo: string;
      colonia: string;
      seccionElectoral: string;
      distritoLocal?: number | null;
    };
  }[];
};

export const TIPO_OPERACION_EVENTO_LABEL: Record<TipoOperacionEventoAsistencia, string> = {
  PASE_LISTA: "Pase de lista",
  MOVILIZACION: "Movilización",
};

export const ESTADO_EVENTO_LABEL: Record<EstadoEvento, string> = {
  PROGRAMADO: "Programado",
  ABIERTO: "Pase abierto",
  CERRADO: "Cerrado",
};

export type FiltroEventosLista = "activos" | "todos" | "cerrados";

export function eventoEstaActivo(estado: EstadoEvento): boolean {
  return estado === "PROGRAMADO" || estado === "ABIERTO";
}

export function filtrarEventosPorEstado<T extends { estado: EstadoEvento }>(
  eventos: T[],
  filtro: FiltroEventosLista,
): T[] {
  if (filtro === "activos") return eventos.filter((e) => eventoEstaActivo(e.estado));
  if (filtro === "cerrados") return eventos.filter((e) => e.estado === "CERRADO");
  return eventos;
}

export const ALCANCE_EVENTO_LABEL: Record<AlcanceEvento, string> = {
  COLONIA: "Por colonia",
  SECCION: "Por sección electoral",
  UNIDAD_TERRITORIAL: "Por unidad territorial",
  DISTRITO: "Por distrito local",
  TIPO_DIRIGENTE: "Por tipo de dirigente (legacy)",
  TODOS: "Todo Coyoacán (sin filtro territorial)",
};

export function badgeEstadoEvento(estado: EstadoEvento): string {
  switch (estado) {
    case "ABIERTO":
      return "badge-pin";
    case "CERRADO":
      return "badge-muted";
    default:
      return "badge-warning";
  }
}

export function formatFechaEvento(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

export function etiquetaFiltroFecha(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return `Filtro ${iso}`;
  const texto = new Date(y, m - 1, d).toLocaleDateString("es-MX", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return `Filtro ${texto}`;
}

export function fechaAyerMexico(ahora = new Date()): string {
  const hoy = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ahora);
  const [y, m, d] = hoy.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

export type FaltaAsistenciaFecha = {
  id: string;
  nombreCompleto: string;
  tipo: string;
  colonia: string;
  seccionElectoral: string;
  distritoLocal: number | null;
  eventos: string[];
};

export type FaltasFechaResponse = {
  fecha: string;
  eventos: {
    id: string;
    titulo: string;
    estado: EstadoEvento;
    hora: string;
    tipoOperacion?: TipoOperacionEventoAsistencia;
  }[];
  faltas: FaltaAsistenciaFecha[];
};

export type EventoCreateForm = import("./validation-asistencia").EventoFormValues;

export { EMPTY_EVENTO } from "./validation-asistencia";
