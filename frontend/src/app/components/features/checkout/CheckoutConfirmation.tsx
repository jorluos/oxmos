import React from 'react';
import type { CheckoutFormState } from './useCheckout';

interface CheckoutConfirmationProps {
  form: CheckoutFormState;
  darkMode: boolean;
  onEdit: () => void;
  onConfirm: () => void;
  municipality: string;
  wompiAvailable: boolean;
  checkingWompi: boolean;
  submitting: boolean;
  error: string;
}

export function CheckoutConfirmation({
  form,
  darkMode,
  onEdit,
  onConfirm,
  municipality,
  wompiAvailable,
  checkingWompi,
  submitting,
  error,
}: CheckoutConfirmationProps) {
  return (
    <div className="space-y-5">
      <h3 className={`border-b pb-3 ${darkMode ? 'border-white/10' : 'border-black/10'}`}>
        Confirmar pedido
      </h3>
      <div className={`border p-4 space-y-1.5 ${darkMode ? 'bg-white/5 border-white/10' : 'bg-black/3 border-black/10'}`}>
        <p className={`text-sm ${darkMode ? 'text-white' : 'text-black'}`}>
          <strong>{form.nombres} {form.apellidos}</strong>
        </p>
        <p className={`text-sm ${darkMode ? 'text-white/60' : 'text-black/60'}`}>
          📱 {form.telefono} · ✉️ {form.correo}
        </p>
        <p className={`text-sm ${darkMode ? 'text-white/60' : 'text-black/60'}`}>
          📍 {form.direccion}, {municipality}
        </p>
        {form.notas && (
          <p className={`text-sm ${darkMode ? 'text-white/50' : 'text-black/50'}`}>
            📝 {form.notas}
          </p>
        )}
      </div>

      <p className={`border p-4 text-sm ${darkMode ? 'border-white/10' : 'border-black/10'}`}>
        Pago en línea con Wompi
      </p>
      {checkingWompi && <p role="status" className="text-sm">Comprobando disponibilidad de Wompi…</p>}
      {!checkingWompi && !wompiAvailable && (
        <p role="alert" className="text-sm text-red-600">El pago en línea no está disponible en este momento.</p>
      )}

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      <div className="flex gap-3">
        <button
          onClick={onEdit}
          disabled={submitting}
          className={`flex-1 border py-3 text-sm transition-colors ${
            darkMode
              ? 'border-white/20 hover:border-white text-white'
              : 'border-black/20 hover:border-black text-black'
          }`}
        >
          Editar datos
        </button>
        <button
          onClick={onConfirm}
          disabled={submitting || !wompiAvailable}
          className={`flex-1 py-3 text-sm tracking-widest uppercase transition-colors disabled:opacity-50 ${
            darkMode
              ? 'bg-white text-black hover:bg-white/80'
              : 'bg-black text-white hover:bg-black/80'
          }`}
        >
          {submitting ? 'Procesando…' : 'Ir a Wompi'}
        </button>
      </div>
    </div>
  );
}
