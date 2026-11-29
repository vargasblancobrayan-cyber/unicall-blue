"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { ArrowRight, ArrowLeftRight, Eye, ShieldCheck, PackageCheck, ReceiptText, ShoppingCart, Users } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { EmptyState } from "@/components/EmptyState";
import { MetricCard } from "@/components/MetricCard";
import { Modal } from "@/components/Modal";
import { CommercialRecord, ShiftRecord, readStoredRecords, readStoredShiftRecords, readStoredShiftChangeRequests } from "@/lib/records";
import { loadStaffShiftChangeRequests } from "@/lib/cloud-schedules";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { commercialMonthRange, loadCommercialRecords } from "@/lib/cloud-records";

function recordDateValue(record: CommercialRecord) {
  return (record.recordDate || record.createdAt || "").slice(0, 10);
}

function soldUnitsFromTreatment(treatment?: string) {
  const firstNumber = treatment?.match(/\d+/)?.[0];
  return firstNumber ? Number(firstNumber) : 0;
}

function workedHoursForRecord(record: ShiftRecord) {
  if (record.status !== "Abierta") return record.workedHours || 0;
  const start = new Date(`${record.date}T${record.startTime}`);
  const diffHours = Math.max(0, (Date.now() - start.getTime()) / 3600000);
  return Number(diffHours.toFixed(2));
}

export default function StaffDashboard() {
  const [records, setRecords] = useState<CommercialRecord[]>([]);
  const [shiftRecords, setShiftRecords] = useState<ShiftRecord[]>([]);
  const [pendingRejections, setPendingRejections] = useState<number | null>(null);
  const [pendingShiftChanges, setPendingShiftChanges] = useState<number | null>(null);
  const [reportDate, setReportDate] = useState("");
  const [campaignFilter, setCampaignFilter] = useState("");
  const [performanceFilter, setPerformanceFilter] = useState("");
  const [selectedOperator, setSelectedOperator] = useState<string | null>(null);

  useEffect(() => {
    const today = new Date();
    const from = new Date(today);
    from.setDate(today.getDate() - 6);
    loadCommercialRecords({ from: from.toISOString().slice(0, 10), to: today.toISOString().slice(0, 10), recordTypes: ["sale"], limit: 750 })
      .then(setRecords)
      .catch(() => setRecords(readStoredRecords()));
    setShiftRecords(readStoredShiftRecords());

    const month = today.toISOString().slice(0, 7);
    loadCommercialRecords({ ...commercialMonthRange(month), recordTypes: ["hidden_rejection"], limit: 220 })
      .then((items) => setPendingRejections(items.filter(({ hiddenRejectionStatus }) =>
        !hiddenRejectionStatus || ["Pendiente", "En revision"].includes(hiddenRejectionStatus)
      ).length))
      .catch(() => setPendingRejections(null));

    const requests = isSupabaseConfigured
      ? loadStaffShiftChangeRequests(month)
      : Promise.resolve(readStoredShiftChangeRequests());
    requests
      .then((items) => setPendingShiftChanges(items.filter(({ workDate, status }) =>
        workDate.startsWith(month) && status === "Pendiente"
      ).length))
      .catch(() => setPendingShiftChanges(null));
  }, []);

  const today = new Date().toISOString().slice(0, 10);

  const salesByDay = useMemo(() => {
    const days = Array.from({ length: 7 }).map((_, index) => {
      const date = new Date();
      date.setDate(date.getDate() - (6 - index));
      const value = date.toISOString().slice(0, 10);
      return {
        date: value,
        day: date.toLocaleDateString("es-CO", { weekday: "short" }),
        label: date.toLocaleDateString("es-CO", { weekday: "short", day: "2-digit" }),
        ventas: 0
      };
    });

    records.forEach((record) => {
      const day = days.find((item) => item.date === recordDateValue(record));
      if (!day) return;
      if (record.type === "sale") day.ventas += 1;
    });

    return days;
  }, [records]);

  const salesChartSummary = useMemo(() => {
    const total = salesByDay.reduce((sum, day) => sum + day.ventas, 0);
    const bestDay = salesByDay.reduce((best, day) => (day.ventas > best.ventas ? day : best), salesByDay[0]);
    const activeDays = salesByDay.filter((day) => day.ventas > 0).length;
    const average = activeDays ? total / activeDays : 0;
    return { total, bestDay, average };
  }, [salesByDay]);

  const selectedDate = reportDate || today;

  const operatorPerformance = useMemo(() => {
    const operatorNames = new Set<string>();
    records.filter((record) => recordDateValue(record) === selectedDate).forEach((record) => operatorNames.add(record.operator || "Sin operador"));
    shiftRecords.filter((record) => record.date === selectedDate).forEach((record) => operatorNames.add(record.operator || "Sin operador"));

    return Array.from(operatorNames).map((operator) => {
      const operatorRecords = records.filter((record) => (record.operator || "Sin operador") === operator);
      const todayRecords = operatorRecords.filter((record) => recordDateValue(record) === selectedDate);
      const sales = todayRecords.filter((record) => record.type === "sale");
      const hours = shiftRecords
        .filter((record) => record.operator === operator && record.date === selectedDate)
        .reduce((total, record) => total + workedHoursForRecord(record), 0);
      const soldUnits = sales.reduce((total, record) => total + soldUnitsFromTreatment(record.treatment), 0);
      const averageCheck = sales.length ? soldUnits / sales.length : 0;
      const salesPerHour = sales.length / Math.max(hours, 10);

      return {
        operator,
        username: todayRecords[0]?.operatorUsername || operatorRecords[0]?.operatorUsername || operator,
        campaign: todayRecords[0]?.campaign || operatorRecords[0]?.campaign || "Sin campana",
        sales: sales.length,
        hours,
        salesPerHour,
        averageCheck
      };
    });
  }, [records, shiftRecords, selectedDate]);

  const selectedDetails = useMemo(() => {
    if (!selectedOperator) return [];
    return records.filter(
      (record) =>
        (record.operatorUsername || record.operator) === selectedOperator &&
        recordDateValue(record) === selectedDate &&
        record.type === "sale"
    );
  }, [records, selectedOperator, selectedDate]);

  const totals = useMemo(() => {
    const todayRecords = records.filter((record) => recordDateValue(record) === today);
    const todaySales = todayRecords.filter((record) => record.type === "sale").length;
    const followUps = todayRecords.filter((record) => ["PENDIENTE", "NO CONTESTA", "PROMETE COMPRAR"].includes(record.result || "PENDIENTE")).length;
    const activeOperators = new Set(shiftRecords.filter((record) => record.date === today).map((record) => record.operator)).size;
    const soldUnits = todayRecords
      .filter((record) => record.type === "sale")
      .reduce((total, record) => total + soldUnitsFromTreatment(record.treatment), 0);

    return {
      activeOperators,
      todaySales,
      followUps,
      averageCheck: todaySales ? soldUnits / todaySales : 0
    };
  }, [records, shiftRecords, today]);

  const campaigns = Array.from(new Set(operatorPerformance.map(({ campaign }) => campaign))).sort();
  const filteredPerformance = operatorPerformance.filter((item) =>
    (!campaignFilter || item.campaign === campaignFilter) &&
    (!performanceFilter || (item.salesPerHour >= 1 ? "goal" : "below") === performanceFilter)
  );

  return (
    <AppLayout role="staff" title="Operación del equipo">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Operadores con jornada" value={String(totals.activeOperators)} helper="Registrados hoy" icon={<Users size={18} />} />
        <MetricCard label="Ventas hoy" value={String(totals.todaySales)} helper="Meta: 1 por hora" icon={<ShoppingCart size={18} />} />
        <MetricCard label="Por seguir" value={String(totals.followUps)} helper="Pedidos pendientes de gestion" icon={<PackageCheck size={18} />} />
        <MetricCard label="Cheque promedio" value={totals.averageCheck ? totals.averageCheck.toFixed(2) : "-"} helper="Unidades vendidas / compras" icon={<ReceiptText size={18} />} />
      </div>

      <section aria-labelledby="staff-pending" className="card mt-6 rounded-xl p-5">
        <h2 id="staff-pending" className="text-lg font-bold text-ink">Pendientes operativos</h2>
        <div className="mt-4 grid gap-2 md:grid-cols-3">
          {[
            { name: "Pedidos por seguir", detail: `${totals.followUps} registrados hoy`, href: "/staff-sales", Icon: PackageCheck },
            { name: "Rechazos ocultos", detail: pendingRejections === null ? "Abrir bandeja" : `${pendingRejections} por revisar este mes`, href: "/staff-hidden-rejections", Icon: ShieldCheck },
            { name: "Cambios de turno", detail: pendingShiftChanges === null ? "Abrir solicitudes" : `${pendingShiftChanges} por revisar este mes`, href: "/staff-shift-changes", Icon: ArrowLeftRight }
          ].map(({ name, detail, href, Icon }) => (
            <Link key={href} href={href} className="flex items-center gap-3 rounded-lg border border-line p-3 text-ink hover:bg-soft">
              <Icon className="shrink-0 text-brand-700" size={18} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{name}</span>
                <span className="block text-xs text-muted">{detail}</span>
              </span>
              <ArrowRight size={16} className="shrink-0" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>

      <section className="mt-6 card overflow-hidden">
        <div className="border-b border-line p-5">
          <h2 className="text-lg font-bold text-ink">Desempeño por operador</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="text-sm font-semibold text-ink">Fecha
              <select className="input-base mt-1" value={selectedDate} onChange={(event) => { setReportDate(event.target.value); setCampaignFilter(""); }}>
                {salesByDay.slice().reverse().map((day) => <option key={day.date} value={day.date}>{day.date === today ? "Hoy" : day.label}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-ink">Campaña
              <select className="input-base mt-1" value={campaignFilter} onChange={(event) => setCampaignFilter(event.target.value)}>
                <option value="">Todas</option>
                {campaigns.map((campaign) => <option key={campaign}>{campaign}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-ink">Estado de la meta
              <select className="input-base mt-1" value={performanceFilter} onChange={(event) => setPerformanceFilter(event.target.value)}>
                <option value="">Todos</option>
                <option value="goal">En meta</option>
                <option value="below">Bajo la meta</option>
              </select>
            </label>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px]">
            <thead className="bg-soft text-left text-xs uppercase text-muted">
              <tr>
                <th className="table-cell">Operador</th>
                <th className="table-cell">Campaña</th>
                <th className="table-cell">Ventas</th>
                <th className="table-cell">Horas</th>
                <th className="table-cell">Ventas / hora</th>
                <th className="table-cell">Cheque promedio</th>
                <th className="table-cell">Detalle</th>
              </tr>
            </thead>
            <tbody>
              {filteredPerformance.length ? (
                filteredPerformance.map((operator) => (
                <tr key={operator.operator}>
                  <td className="table-cell font-semibold">{operator.username}</td>
                  <td className="table-cell">{operator.campaign}</td>
                  <td className="table-cell">{operator.sales}</td>
                  <td className="table-cell">{operator.hours.toFixed(1)} / 10</td>
                  <td className={`table-cell font-bold ${operator.salesPerHour < 1 ? "text-amber-700" : "text-emerald-700"}`}>{operator.salesPerHour.toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    <span className="block text-xs font-medium text-muted">{operator.salesPerHour < 1 ? "Bajo la meta" : "En meta"}</span>
                  </td>
                  <td className="table-cell">{operator.averageCheck ? operator.averageCheck.toFixed(2) : "-"}</td>
                  <td className="table-cell">
                    <button className="btn-secondary py-1.5" onClick={() => setSelectedOperator(operator.username)}>
                      <Eye size={15} /> Ver pedidos
                    </button>
                  </td>
                </tr>
                ))
              ) : (
                <tr>
                  <td className="table-cell text-muted" colSpan={7}>
                    No hay registros que coincidan con los filtros.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-6">
        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-5">
            <div>
              <p className="text-xs font-bold uppercase text-brand-700">Últimos 7 días</p>
              <h2 className="mt-1 text-lg font-black text-ink">Ventas por día</h2>
              <p className="mt-1 text-sm text-muted">Tendencia de ventas registradas.</p>
            </div>
            <div className="grid w-full sm:w-auto grid-cols-3 overflow-hidden rounded-md border border-line bg-soft text-center">
              <div className="p-3">
                <p className="text-xs font-bold uppercase text-muted">Total</p>
                <p className="mt-1 text-xl font-black text-ink">{salesChartSummary.total}</p>
              </div>
              <div className="border-x border-line p-3">
                <p className="text-xs font-bold uppercase text-muted">Mejor día</p>
                <p className="mt-1 text-xl font-black text-emerald-700">{salesChartSummary.bestDay?.ventas || 0}</p>
              </div>
              <div className="p-3">
                <p className="text-xs font-bold uppercase text-muted">Promedio</p>
                <p className="mt-1 text-xl font-black text-brand-700">{salesChartSummary.average.toFixed(1)}</p>
              </div>
            </div>
          </div>
          {salesChartSummary.total > 0 ? <div className="h-64 px-4 py-5">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={salesByDay} margin={{ top: 24, right: 14, bottom: 6, left: 0 }}>
                <defs>
                  <linearGradient id="salesBlue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#1d4ed8" />
                    <stop offset="100%" stopColor="#38bdf8" />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e3eaf5" />
                <XAxis dataKey="label" tick={{ fill: "#53657d", fontSize: 12, fontWeight: 700 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: "#53657d", fontSize: 12 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip
                  cursor={{ fill: "#eff6ff" }}
                  formatter={(value) => [`${value} ventas`, "Ventas"]}
                  labelFormatter={(label) => `Dia ${label}`}
                />
                <Bar dataKey="ventas" fill="url(#salesBlue)" radius={[8, 8, 0, 0]} maxBarSize={92} background={{ fill: "#f4f7fb", radius: 8 }}>
                  <LabelList dataKey="ventas" position="top" className="fill-ink text-xs font-bold" formatter={(value: number) => (value ? String(value) : "")} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div> : <p className="p-5 text-sm text-muted">No hay ventas registradas en los últimos siete días.</p>}
        </div>
      </section>

      <Modal title={`Movimientos de ${selectedOperator || "operador"}`} open={Boolean(selectedOperator)} onClose={() => setSelectedOperator(null)}>
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3">
            <div className="rounded-md bg-emerald-50 p-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700"><ShoppingCart size={16} /> Ventas</div>
              <p className="mt-1 text-2xl font-bold text-emerald-700">{selectedDetails.filter((record) => record.type === "sale").length}</p>
            </div>
          </div>

          {selectedDetails.length ? (
            <div className="divide-y divide-line overflow-hidden rounded-md border border-line">
              {selectedDetails.map((record) => (
                <div className="flex items-center justify-between gap-3 p-3" key={record.id}>
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="mt-0.5 rounded-md bg-emerald-50 p-2 text-emerald-700">
                      <PackageCheck size={17} />
                    </span>
                    <div className="min-w-0">
                      <p className="font-bold text-ink">Pedido {record.orderNumber || "Sin numero"}</p>
                      <p className="text-sm text-muted">{record.product || record.campaign || "Sin producto"}</p>
                      {record.observation ? <p className="mt-1 text-xs text-muted">{record.observation}</p> : null}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-700">
                      VENTA
                    </span>
                    <p className="mt-2 font-bold text-ink">{record.treatment || "Sin tratamiento"}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="Sin movimientos" description="No hay movimientos registrados para este usuario en la fecha seleccionada." />
          )}
          <button className="btn-secondary w-full justify-center" onClick={() => setSelectedOperator(null)}>Cerrar</button>
        </div>
      </Modal>
    </AppLayout>
  );
}
