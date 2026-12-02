import { useEffect, useState } from 'react';
import axios from '../../../../axios';
import { useApp } from '../../../context/AppContext';
import type { PaymentStatus } from '../../../types';

const resultMessages: Record<PaymentStatus, { title: string; message: string }> = {
  pagado: { title: 'Pago aprobado', message: 'Recibimos el pago de tu pedido.' },
  pendiente: { title: 'Pago pendiente', message: 'Puedes volver a consultar el estado mientras Wompi confirma la transacción.' },
  fallido: { title: 'Pago sin aprobar', message: 'Conservamos los productos en tu carrito para que puedas volver a intentarlo.' },
  anulado: { title: 'Pago anulado', message: 'Wompi informó que la transacción fue anulada.' },
  reembolsado: { title: 'Pago reembolsado', message: 'El pago de este pedido figura como reembolsado.' },
};

export function WompiResult({ reference, transactionId }: { reference: string; transactionId: string | null }) {
  const { fetchCart, navigate } = useApp();
  const [status, setStatus] = useState<PaymentStatus | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setChecking(true);
    setError(false);
    axios.post<{ payment_status: PaymentStatus }>(
      '/api/payments/wompi/orders/' + encodeURIComponent(reference),
      { transaction_id: transactionId },
      { signal: controller.signal },
    ).then(({ data }) => {
      if (controller.signal.aborted) return;
      setStatus(data.payment_status);
      if (data.payment_status === 'pagado') void fetchCart();
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    }).finally(() => {
      if (!controller.signal.aborted) setChecking(false);
    });
    return () => controller.abort();
  }, [reference, transactionId, attempt, fetchCart]);

  const result = status ? resultMessages[status] : null;

  return (
    <section className="max-w-xl mx-auto px-4 pt-32 pb-20 text-center">
      <div aria-live="polite">
        <h1 className="text-3xl font-light mb-4">
          {checking ? 'Consultando el pago…' : error ? 'No pudimos consultar el pago' : result?.title}
        </h1>
        <p className="text-sm mb-2">Pedido <strong>{reference}</strong></p>
        {!checking && <p className="text-sm opacity-70">{error ? 'Intenta consultar de nuevo.' : result?.message}</p>}
      </div>
      <div className="mt-8 flex flex-wrap justify-center gap-4">
        {!checking && (error || status === 'pendiente') && (
          <button className="border px-5 py-3 text-sm" onClick={() => setAttempt(value => value + 1)}>
            Actualizar estado
          </button>
        )}
        {!checking && (status === 'fallido' || status === 'anulado' || error || (status === 'pendiente' && !transactionId)) && (
          <a className="border px-5 py-3 text-sm" href="/checkout">Volver al checkout</a>
        )}
        <button className="border px-5 py-3 text-sm" onClick={() => navigate('catalog')}>Seguir comprando</button>
      </div>
    </section>
  );
}
