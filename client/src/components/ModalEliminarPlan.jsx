import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Trash2,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Power,
  ArrowRight,
  ArrowLeftRight,
  ChevronDown,
  Layers,
  Loader2,
  X,
} from 'lucide-react';
import api, { getErrorMessage } from '../api/axios';
import { useToast } from '../context/ToastContext.jsx';
import { formatMoney } from '../utils/format';

export default function ModalEliminarPlan({ open, plan, onClose, onCompleted }) {
  const toast = useToast();

  const [loadingUso, setLoadingUso] = useState(false);
  const [sociosCount, setSociosCount] = useState(0);
  const [sociosActivosCount, setSociosActivosCount] = useState(0);
  const [sociosMuestra, setSociosMuestra] = useState([]);
  const [planesDestino, setPlanesDestino] = useState([]);

  // 'deactivate' | 'reassign'
  const [mode, setMode] = useState('deactivate');
  const [showSocios, setShowSocios] = useState(false);
  const [targetPlanId, setTargetPlanId] = useState('');
  const [busyAction, setBusyAction] = useState(''); // '' | 'delete' | 'deactivate'
  const [serverError, setServerError] = useState('');
  const [imgError, setImgError] = useState(false);

  const cargarUsoEnVivo = useCallback(async (planId, signalRef) => {
    setLoadingUso(true);
    try {
      const { data } = await api.get(`/admin/planes/${planId}/uso`);
      if (!signalRef.alive) return;
      setSociosCount(data.sociosCount ?? 0);
      setSociosActivosCount(data.sociosActivosCount ?? 0);
      setSociosMuestra(Array.isArray(data.sociosMuestra) ? data.sociosMuestra : []);
      const destinos = Array.isArray(data.planesDestino) ? data.planesDestino : [];
      setPlanesDestino(destinos);
      setTargetPlanId((prev) => (destinos.some((d) => d.id === prev) ? prev : ''));
    } catch (err) {
      if (!signalRef.alive) return;
      setServerError(getErrorMessage(err));
    } finally {
      if (signalRef.alive) setLoadingUso(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !plan?.id) return undefined;

    const signalRef = { alive: true };
    setServerError('');
    setBusyAction('');
    setTargetPlanId('');
    setShowSocios(false);
    setImgError(false);
    setMode(plan.estado === 'Inactivo' ? 'reassign' : 'deactivate');
    setSociosCount(plan.socios_count ?? 0);
    setSociosActivosCount(plan.socios_activos_count ?? 0);
    setSociosMuestra([]);
    setPlanesDestino([]);

    cargarUsoEnVivo(plan.id, signalRef);

    return () => {
      signalRef.alive = false;
    };
  }, [open, plan, cargarUsoEnVivo]);

  // Cierre con Escape y bloqueo de scroll del body (mismo protocolo que Modal.jsx)
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !busyAction && !document.body.classList.contains('driver-active')) {
        onClose?.();
      }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, busyAction, onClose]);

  const selectedDestino = useMemo(
    () => planesDestino.find((p) => p.id === targetPlanId) || null,
    [planesDestino, targetPlanId]
  );

  if (!open || !plan) return null;

  const isActive = plan.estado === 'Activo';
  const hasSocios = sociosCount > 0;
  const restantesMuestra = Math.max(0, sociosCount - sociosMuestra.length);

  const handleDeactivate = async () => {
    if (!isActive) return;
    setServerError('');
    setBusyAction('deactivate');
    try {
      await api.patch(`/admin/planes/${plan.id}/estado`, { estado: 'Inactivo' });
      toast(`Plan "${plan.nombre}" desactivado. Los socios actuales conservan su membresía.`, 'warning');
      onCompleted?.();
      onClose();
    } catch (err) {
      setServerError(getErrorMessage(err));
    } finally {
      setBusyAction('');
    }
  };

  const handleDelete = async () => {
    setServerError('');
    if (hasSocios && !targetPlanId) {
      setServerError('Seleccioná un plan activo de destino para reasignar a los socios antes de eliminar.');
      return;
    }

    setBusyAction('delete');
    try {
      const params = hasSocios && targetPlanId ? { reasignarPlanId: targetPlanId } : undefined;
      const { data } = await api.delete(`/admin/planes/${plan.id}`, {
        params,
        data: hasSocios && targetPlanId ? { reasignar_plan_id: targetPlanId } : undefined,
      });

      if (data.sociosReasignados > 0 && data.planDestino?.nombre) {
        toast(
          `Plan "${plan.nombre}" eliminado · ${data.sociosReasignados} ${
            data.sociosReasignados === 1 ? 'socio reasignado' : 'socios reasignados'
          } a "${data.planDestino.nombre}"`,
          'success'
        );
      } else {
        toast(`Plan "${plan.nombre}" eliminado definitivamente`, 'warning');
      }

      onCompleted?.();
      onClose();
    } catch (err) {
      // Si se vinculó un socio justo antes de confirmar, refrescamos los datos en vivo
      if (err.response?.status === 409 && err.response?.data?.code === 'PLAN_IN_USE') {
        await cargarUsoEnVivo(plan.id, { alive: true });
        setMode('deactivate');
      }
      setServerError(getErrorMessage(err));
    } finally {
      setBusyAction('');
    }
  };

  const canConfirmDelete = !loadingUso && !busyAction && (!hasSocios || Boolean(targetPlanId));

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/75 backdrop-blur-sm animate-fade-in"
        onClick={busyAction ? undefined : onClose}
      />

      {/* Ventana idéntica al mockup */}
      <div className="relative flex max-h-[92vh] w-full max-w-[540px] flex-col overflow-hidden rounded-[20px] border border-[#242424] bg-[#111111] shadow-[0_32px_90px_-18px_rgba(0,0,0,0.9)] animate-scale-in">
        {/* Header */}
        <div className="flex items-start gap-3.5 border-b border-[#202020] px-6 py-5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] border border-[#4a2024] bg-[#261316] text-[#f26464]">
            <Trash2 className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1 pt-0.5">
            <h2 className="text-[18px] font-bold leading-tight tracking-tight text-white">
              Eliminar Plan
            </h2>
            <p className="mt-0.5 text-[13.5px] text-[#8e8e93]">
              {hasSocios
                ? 'Resolvé los socios vinculados antes de continuar'
                : 'Confirmá la baja definitiva de este plan del catálogo'}
            </p>
          </div>
          <button
            type="button"
            onClick={busyAction ? undefined : onClose}
            disabled={Boolean(busyAction)}
            aria-label="Cerrar"
            className="mt-1 rounded-lg p-1 text-[#8e8e93] transition-colors hover:bg-white/[0.05] hover:text-white disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {serverError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-500/25 bg-red-500/5 p-3 text-xs text-red-300 animate-shake">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span className="leading-relaxed">{serverError}</span>
            </div>
          )}

          {/* Tarjeta resumen del Plan */}
          <div className="rounded-2xl border border-[#262626] bg-[#161616] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-[#202020]">
                  {plan.imagen_url && !imgError ? (
                    <img
                      src={plan.imagen_url}
                      alt={plan.nombre}
                      referrerPolicy="no-referrer"
                      onError={() => setImgError(true)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Layers className="h-5 w-5 text-gray-500" />
                  )}
                </div>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-[16px] font-bold text-white">{plan.nombre}</h3>
                    {isActive ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1b4d33] bg-[#0f291e] px-2.5 py-0.5 text-[12px] font-semibold text-[#34d399]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#34d399]" />
                        Activo
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#4a2024] bg-[#261316] px-2.5 py-0.5 text-[12px] font-semibold text-[#f26464]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#f26464]" />
                        Inactivo
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[13.5px] text-[#8e8e93] tabular-nums">
                    Arancel: <span className="font-semibold text-[#d4d4d8]">{formatMoney(plan.precio)}</span>
                  </p>
                </div>
              </div>

              {/* Pill derecha de socios (desplegable si tiene socios) */}
              <div className="shrink-0">
                {loadingUso ? (
                  <span className="inline-flex items-center gap-2 rounded-xl border border-[#2c2c2c] bg-[#1c1c1c] px-3.5 py-2 text-[12.5px] font-medium text-[#9ca3af]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
                    Verificando…
                  </span>
                ) : hasSocios ? (
                  <button
                    type="button"
                    onClick={() => setShowSocios((v) => !v)}
                    aria-expanded={showSocios}
                    className="inline-flex items-center gap-2 rounded-xl border border-[#5c4318] bg-[#241b0e] px-3.5 py-2 text-[12.5px] font-semibold text-[#eab308] transition-colors hover:border-[#78571e] hover:bg-[#2d2211]"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#eab308]" />
                    <span className="tabular-nums">
                      {sociosCount} {sociosCount === 1 ? 'socio' : 'socios'} ({sociosActivosCount}{' '}
                      {sociosActivosCount === 1 ? 'activo' : 'activos'})
                    </span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 shrink-0 text-[#eab308]/80 transition-transform duration-200 ${
                        showSocios ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#1b4d33] bg-[#0f291e] px-3 py-1.5 text-[12px] font-semibold text-[#34d399]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    0 socios
                  </span>
                )}
              </div>
            </div>

            {/* Desplegable de socios vinculados al tocar el botón ámbar */}
            {hasSocios && showSocios && sociosMuestra.length > 0 && (
              <div className="mt-3.5 border-t border-[#242424] pt-3 animate-fade-in">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#8e8e93]">
                  Socios vinculados a este plan
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {sociosMuestra.map((s) => (
                    <span
                      key={s.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#2a2a2a] bg-[#111111] px-2.5 py-1 text-xs font-medium text-gray-200"
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          s.estado === 'Activo' ? 'bg-[#34d399]' : 'bg-gray-500'
                        }`}
                      />
                      <span>
                        {s.nombre} {s.apellido}
                      </span>
                    </span>
                  ))}
                  {restantesMuestra > 0 && (
                    <span className="rounded-lg border border-[#2a2a2a] bg-[#1c1c1c] px-2.5 py-1 text-xs font-semibold text-[#9ca3af]">
                      +{restantesMuestra} más
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Escenario A: 0 socios */}
          {!hasSocios ? (
            <div className="rounded-2xl border border-[#262626] bg-[#161616] p-5">
              <div className="flex items-center justify-between gap-3">
                <h4 className="text-[15px] font-bold text-white">Listo para eliminar sin conflictos</h4>
                <span className="rounded-full border border-[#1b4d33] bg-[#0f291e] px-3 py-0.5 text-[12px] font-semibold text-[#34d399]">
                  Seguro
                </span>
              </div>
              <p className="mt-2.5 text-[13.5px] leading-[1.6] text-[#9ca3af]">
                Ningún socio tiene asignado el plan <strong className="font-semibold text-white">{plan.nombre}</strong>{' '}
                actualmente. Los comprobantes de pago históricos registrados con este nombre se conservarán intactos.
              </p>
            </div>
          ) : (
            /* Escenario B: Tiene socios asociados (idéntico a la imagen) */
            <>
              <div>
                <p className="mb-2.5 text-[13.5px] font-medium text-[#9ca3af]">
                  Elegí cómo querés proceder
                </p>

                {/* Selector segmentado de 2 pestañas */}
                <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[#262626] bg-[#141414] p-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('deactivate');
                      if (serverError) setServerError('');
                    }}
                    className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-[13.5px] transition-all ${
                      mode === 'deactivate'
                        ? 'border-[#333333] bg-[#222222] font-semibold text-white shadow-sm'
                        : 'border-transparent bg-transparent font-medium text-[#9ca3af] hover:text-gray-200'
                    }`}
                  >
                    <Power className="h-4 w-4 shrink-0 text-[#eab308]" />
                    <span>Solo desactivar</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMode('reassign');
                      if (serverError) setServerError('');
                    }}
                    className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-[13.5px] transition-all ${
                      mode === 'reassign'
                        ? 'border-[#333333] bg-[#222222] font-semibold text-white shadow-sm'
                        : 'border-transparent bg-transparent font-medium text-[#9ca3af] hover:text-gray-200'
                    }`}
                  >
                    <ArrowLeftRight className="h-4 w-4 shrink-0 text-[#f45b69]" />
                    <span>Reasignar y eliminar</span>
                  </button>
                </div>
              </div>

              {/* Panel inferior dinámico según la pestaña seleccionada */}
              {mode === 'deactivate' ? (
                <div className="rounded-2xl border border-[#262626] bg-[#161616] p-5 animate-fade-in">
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="text-[15px] font-bold text-white">Dejar de ofrecer este plan</h4>
                    <span className="rounded-full border border-[#1b4d33] bg-[#0f291e] px-3 py-0.5 text-[12px] font-semibold text-[#34d399]">
                      Recomendado
                    </span>
                  </div>
                  <p className="mt-2.5 text-[13.5px] leading-[1.6] text-[#9ca3af]">
                    {isActive ? (
                      <>
                        Pasa el plan a <strong className="font-semibold text-white">Inactivo</strong>. No aparecerá
                        para nuevos socios ni cobros futuros, pero{' '}
                        {sociosCount === 1
                          ? 'el socio actual lo conserva'
                          : `los ${sociosCount} socios actuales lo conservan`}{' '}
                        sin conflictos en sus fichas.
                      </>
                    ) : (
                      <>
                        Este plan ya se encuentra <strong className="font-semibold text-white">Inactivo</strong>. No se
                        ofrece para nuevos socios ni cobros futuros, y{' '}
                        {sociosCount === 1
                          ? 'el socio actual conserva'
                          : `los ${sociosCount} socios actuales conservan`}{' '}
                        su ficha sin conflictos.
                      </>
                    )}
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl border border-[#262626] bg-[#161616] p-5 space-y-3.5 animate-fade-in">
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="text-[15px] font-bold text-white">Reasignar socios y borrar plan</h4>
                    <span className="rounded-full border border-[#4a2024] bg-[#261316] px-3 py-0.5 text-[12px] font-semibold text-[#f26464]">
                      Permanente
                    </span>
                  </div>
                  <p className="text-[13.5px] leading-[1.6] text-[#9ca3af]">
                    Elegí el plan activo al que pasarán{' '}
                    {sociosCount === 1 ? 'el socio vinculado' : `los ${sociosCount} socios vinculados`} antes de
                    eliminar <strong className="font-semibold text-white">{plan.nombre}</strong> definitivamente.
                  </p>

                  {planesDestino.length > 0 ? (
                    <div className="space-y-2.5 pt-0.5">
                      <div className="relative">
                        <select
                          id="select-reasignar-plan"
                          value={targetPlanId}
                          onChange={(e) => {
                            setTargetPlanId(e.target.value);
                            if (serverError) setServerError('');
                          }}
                          disabled={Boolean(busyAction)}
                          className="w-full cursor-pointer appearance-none rounded-xl border border-[#2c2c2c] bg-[#111111] px-3.5 py-2.5 pr-10 text-sm text-white transition-colors focus:border-white/30 focus:outline-none"
                        >
                          <option value="" className="bg-[#161616] text-[#8e8e93]">
                            Seleccioná un plan activo de destino…
                          </option>
                          {planesDestino.map((p) => (
                            <option key={p.id} value={p.id} className="bg-[#161616] text-white">
                              {p.nombre} — {formatMoney(p.precio)}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8e8e93]" />
                      </div>

                      {selectedDestino && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#262626] bg-[#111111] px-3.5 py-2 text-xs animate-fade-in">
                          <span className="text-[#9ca3af]">
                            Se {sociosCount === 1 ? 'migrará' : 'migrarán'}{' '}
                            <strong className="text-white">
                              {sociosCount} {sociosCount === 1 ? 'socio' : 'socios'}
                            </strong>
                          </span>
                          <span className="inline-flex items-center gap-1.5 font-semibold">
                            <span className="text-[#f26464] line-through">{plan.nombre}</span>
                            <ArrowRight className="h-3.5 w-3.5 text-[#8e8e93]" />
                            <span className="text-[#34d399]">{selectedDestino.nombre}</span>
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-start gap-2.5 rounded-xl border border-[#5c4318] bg-[#241b0e]/60 p-3 text-xs text-[#eab308]">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        No hay otros planes <strong className="text-white">Activos</strong> disponibles para recibir a
                        estos socios. Creá o activá otro plan primero.
                      </span>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 border-t border-[#202020] bg-[#111111] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(busyAction)}
            className="rounded-xl border border-[#2c2c2c] bg-[#181818] px-5 py-2.5 text-[14px] font-semibold text-gray-200 transition-colors hover:border-[#3d3d3d] hover:bg-[#222222] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancelar
          </button>

          {hasSocios && mode === 'deactivate' ? (
            <button
              type="button"
              onClick={handleDeactivate}
              disabled={!isActive || Boolean(busyAction)}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-2.5 text-[14px] font-bold text-[#111111] shadow-sm transition-all hover:bg-gray-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busyAction === 'deactivate' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Desactivando…</span>
                </>
              ) : (
                <>
                  <Power className="h-4 w-4 stroke-[2.25]" />
                  <span>{isActive ? 'Desactivar Plan' : 'Plan ya Inactivo'}</span>
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleDelete}
              disabled={!canConfirmDelete}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#e5484d] px-5 py-2.5 text-[14px] font-bold text-white shadow-sm transition-all hover:bg-[#d93d42] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busyAction === 'delete' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Eliminando…</span>
                </>
              ) : (
                <>
                  <Trash2 className="h-4 w-4 stroke-[2.1]" />
                  <span>{hasSocios ? 'Reasignar y Eliminar' : 'Eliminar Plan'}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
