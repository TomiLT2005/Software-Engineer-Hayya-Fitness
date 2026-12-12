import { useEffect, useState } from 'react';
import { Trash2, AlertCircle, Loader2, Users } from 'lucide-react';
import Modal from './Modal.jsx';
import api, { getErrorMessage } from '../api/axios';
import { useToast } from '../context/ToastContext.jsx';
import { formatMoney } from '../utils/format';

export default function ModalEliminarPlan({ open, plan, onClose, onCompleted }) {
  const toast = useToast();

  const [loadingUso, setLoadingUso] = useState(false);
  const [sociosCount, setSociosCount] = useState(0);
  const [tieneDependencias, setTieneDependencias] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [serverError, setServerError] = useState('');

  useEffect(() => {
    if (!open || !plan?.id) return undefined;

    let alive = true;
    setServerError('');
    setDeleting(false);
    setLoadingUso(true);
    setSociosCount(Number(plan.socios_count ?? 0));
    setTieneDependencias(Number(plan.socios_count ?? 0) > 0);

    api
      .get(`/admin/planes/${plan.id}/uso`)
      .then(({ data }) => {
        if (!alive) return;
        setSociosCount(data.sociosCount ?? 0);
        setTieneDependencias(Boolean(data.tieneDependencias));
      })
      .catch((err) => {
        if (!alive) return;
        setServerError(getErrorMessage(err));
      })
      .finally(() => {
        if (alive) setLoadingUso(false);
      });

    return () => {
      alive = false;
    };
  }, [open, plan]);

  if (!open || !plan) return null;

  const handleDelete = async () => {
    if (tieneDependencias || deleting || loadingUso) return;
    setServerError('');
    setDeleting(true);
    try {
      await api.delete(`/admin/planes/${plan.id}`);
      toast(`Plan "${plan.nombre}" eliminado`, 'warning');
      onCompleted?.();
      onClose();
    } catch (err) {
      if (err.response?.status === 409) {
        setTieneDependencias(true);
      }
      setServerError(getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const mensajeBloqueo =
    'Este plan tiene socios asociados o registros históricos y no se puede eliminar.';

  return (
    <Modal
      open={open}
      onClose={deleting ? undefined : onClose}
      title="Eliminar Plan"
      subtitle={`${plan.nombre} · ${formatMoney(plan.precio)}`}
      icon={Trash2}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={deleting} className="btn-ghost">
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={deleting || loadingUso || tieneDependencias}
            className="btn-danger"
          >
            {deleting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Eliminando…
              </>
            ) : (
              <>
                <Trash2 className="h-4 w-4" />
                Eliminar plan
              </>
            )}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-xl border border-line bg-ink-750/60 px-4 py-3 text-xs">
          <span className="font-semibold text-white">{plan.nombre}</span>
          <span className="inline-flex items-center gap-1.5 text-muted tabular-nums">
            <Users className="h-3.5 w-3.5 text-brand" />
            {sociosCount} {sociosCount === 1 ? 'socio' : 'socios'}
          </span>
        </div>

        <p className="text-sm leading-relaxed text-gray-200">
          ¿Estás seguro de que querés eliminar este plan? Esta acción no se puede deshacer.
        </p>

        {loadingUso && (
          <div className="flex items-center gap-2 text-xs text-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" />
            <span>Verificando dependencias del plan…</span>
          </div>
        )}

        {!loadingUso && tieneDependencias && (
          <div className="flex items-start gap-2.5 rounded-xl border border-red-500/25 bg-red-500/5 p-3 text-xs text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <span className="leading-relaxed">{mensajeBloqueo}</span>
          </div>
        )}

        {serverError && serverError !== mensajeBloqueo && (
          <div className="flex items-start gap-2.5 rounded-xl border border-red-500/25 bg-red-500/5 p-3 text-xs text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <span className="leading-relaxed">{serverError}</span>
          </div>
        )}
      </div>
    </Modal>
  );
}
