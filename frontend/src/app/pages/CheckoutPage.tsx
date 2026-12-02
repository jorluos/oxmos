import React from 'react';
import { ChevronLeft } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useCheckout, wompiResultUrl } from '../components/features/checkout/useCheckout';
import { CheckoutForm } from '../components/features/checkout/CheckoutForm';
import { CheckoutConfirmation } from '../components/features/checkout/CheckoutConfirmation';
import { OrderSummary } from '../components/features/checkout/OrderSummary';
import { WompiResult } from '../components/features/checkout/WompiResult';
import { WompiWidgetButton } from '../components/features/checkout/WompiWidgetButton';

export function CheckoutPage() {
  const { authLoading, currentUser } = useApp();
  const search = new URLSearchParams(window.location.search);
  const reference = search.get('wompi_order');
  const transactionId = search.get('id');
  if (authLoading) return <p role="status" className="pt-32 text-center">Cargando checkout…</p>;
  if (!currentUser) {
    const loginQuery = new URLSearchParams({ volver: 'checkout' });
    if (reference) loginQuery.set('wompi_order', reference);
    if (transactionId) loginQuery.set('id', transactionId);
    return (
      <div className="pt-32 text-center">
        <h1 className="text-xl mb-4">Inicia sesión para continuar</h1>
        <a className="inline-block border px-5 py-3 text-sm" href={'/login?' + loginQuery}>Iniciar sesión</a>
      </div>
    );
  }
  if (reference) return <WompiResult reference={reference} transactionId={transactionId} />;
  return <CheckoutPurchase />;
}

function CheckoutPurchase() {
  const { cart, cartTotal, getProduct, navigate, darkMode } = useApp();
  const {
    step,
    setStep,
    form,
    errors,
    handleFieldChange,
    wompi,
    submit,
    busy,
    municipalities,
    municipalitiesError,
    checkingWompi,
    submitError,
  } = useCheckout();

  if (wompi?.pending_order) {
    return (
      <section className="max-w-xl mx-auto px-4 pt-32 pb-20 text-center">
        <h1 className="text-3xl font-light mb-4">Tienes un pago pendiente</h1>
        <p className="text-sm mb-6">Pedido <strong>{wompi.pending_order}</strong></p>
        {wompi.checkout_widget ? (
          <WompiWidgetButton config={wompi.checkout_widget} />
        ) : (
          <a className="inline-block border px-5 py-3 text-sm" href={wompi.checkout_url ?? wompiResultUrl(wompi.pending_order)}>
            {wompi.checkout_url ? 'Continuar en Wompi' : 'Consultar estado del pago'}
          </a>
        )}
      </section>
    );
  }

  if (cart.length === 0) {
    return (
      <section className="pt-32 text-center">
        <h1 className="text-xl mb-4">Tu carrito está vacío</h1>
        <button className="border px-5 py-3 text-sm" onClick={() => navigate('catalog')}>Ir al catálogo</button>
      </section>
    );
  }

  return (
    <div className={`pt-16 min-h-screen transition-colors ${darkMode ? 'bg-black text-white' : 'bg-white text-black'}`}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <button
          onClick={() => (step === 'summary' ? setStep('info') : navigate('catalog'))}
          disabled={busy}
          className={`flex items-center gap-2 text-xs tracking-widest uppercase mb-8 transition-colors ${
            darkMode ? 'text-white/40 hover:text-white' : 'text-black/40 hover:text-black'
          }`}
        >
          <ChevronLeft size={14} />
          {step === 'summary' ? 'Volver a datos' : 'Seguir comprando'}
        </button>

        <div className="mb-8">
          <span className={`text-xs tracking-[0.4em] uppercase ${darkMode ? 'text-white/40' : 'text-black/40'}`}>
            Finalizar compra
          </span>
          <h1 className="text-3xl font-light mt-1">
            {step === 'info' ? 'Datos de entrega' : 'Confirmación'}
          </h1>
        </div>

        {/* Steps indicator */}
        <div className="flex items-center gap-4 mb-10 text-xs">
          <span className={`flex items-center gap-1.5 ${step === 'info' ? 'font-medium' : darkMode ? 'text-white/40' : 'text-black/40'}`}>
            <span className={`w-5 h-5 rounded-full border flex items-center justify-center text-[10px] ${
              step === 'info'
                ? darkMode ? 'border-white bg-white text-black' : 'border-black bg-black text-white'
                : 'border-current'
            }`}>1</span>
            Información
          </span>
          <span className={darkMode ? 'text-white/20' : 'text-black/20'}>——</span>
          <span className={`flex items-center gap-1.5 ${step === 'summary' ? 'font-medium' : darkMode ? 'text-white/40' : 'text-black/40'}`}>
            <span className={`w-5 h-5 rounded-full border flex items-center justify-center text-[10px] ${
              step === 'summary'
                ? darkMode ? 'border-white bg-white text-black' : 'border-black bg-black text-white'
                : 'border-current'
            }`}>2</span>
            Confirmación
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-10">
          {/* Main Form/Confirmation */}
          <div className="lg:col-span-3">
            {step === 'info' ? (
              <CheckoutForm
                form={form}
                errors={errors}
                darkMode={darkMode}
                onChange={handleFieldChange}
                onSubmit={() => void submit(false)}
                municipalities={municipalities}
                municipalitiesError={municipalitiesError}
                busy={busy}
                submitError={submitError}
              />
            ) : (
              <CheckoutConfirmation
                form={form}
                darkMode={darkMode}
                onEdit={() => setStep('info')}
                onConfirm={() => void submit(true)}
                municipality={[...new Set(municipalities?.[form.municipio])].join(', ')}
                checkingWompi={checkingWompi}
                wompiAvailable={wompi?.available ?? false}
                submitting={busy}
                error={submitError}
              />
            )}
          </div>

          {/* Order Summary */}
          <div className="lg:col-span-2">
            <OrderSummary
              cart={cart}
              cartTotal={cartTotal}
              getProduct={getProduct}
              darkMode={darkMode}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export { CheckoutPage as Checkout };
