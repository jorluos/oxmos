import { useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import axios from '../../../../axios';
import { useApp } from '../../../context/AppContext';
import type { CheckoutOrderPayload, WompiCheckoutDetails } from '../../../types';

export interface CheckoutFormState {
  nombres: string;
  apellidos: string;
  cedula: string;
  telefono: string;
  correo: string;
  direccion: string;
  municipio: string;
  notas: string;
}

export type CheckoutErrors = Partial<Record<keyof CheckoutFormState, string>>;
export type Municipalities = Record<string, [city: string, department: string]>;

interface WompiCheckout extends WompiCheckoutDetails {
  available: boolean;
  pending_order: string | null;
}

const fields: Record<string, keyof CheckoutFormState> = {
  'delivery.first_name': 'nombres',
  'delivery.last_name': 'apellidos',
  'delivery.document': 'cedula',
  'delivery.phone': 'telefono',
  'delivery.email': 'correo',
  'delivery.street': 'direccion',
  'delivery.municipality_id': 'municipio',
  notes: 'notas',
};

export function wompiResultUrl(reference: string, transactionId?: string) {
  const query = new URLSearchParams({ wompi_order: reference });
  if (transactionId) query.set('id', transactionId);
  return '/checkout?' + query;
}

export function useCheckout() {
  const { currentUser, addOrder } = useApp();
  const [step, setStep] = useState<'info' | 'summary'>('info');
  const [wompi, setWompi] = useState<WompiCheckout | null>(null);
  const [checkingWompi, setCheckingWompi] = useState(true);
  const [municipalities, setMunicipalities] = useState<Municipalities | null>(null);
  const [municipalitiesError, setMunicipalitiesError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const inFlight = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    axios.get<WompiCheckout>('/api/payments/wompi/checkout', options)
      .then(({ data }) => setWompi(data))
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setCheckingWompi(false);
      });
    axios.get<Municipalities>('/api/checkout/municipalities', options)
      .then(({ data }) => setMunicipalities(data))
      .catch(() => {
        if (!controller.signal.aborted) setMunicipalitiesError(true);
      });
    return () => controller.abort();
  }, []);

  const defaultAddress = currentUser?.addresses?.find(a => a.is_default_shipping) ?? currentUser?.addresses?.[0];
  const [form, setForm] = useState<CheckoutFormState>({
    nombres: currentUser?.first_name ?? '',
    apellidos: currentUser?.last_name ?? '',
    cedula: currentUser?.document_number ?? '',
    telefono: currentUser?.phone ?? '',
    correo: currentUser?.email ?? '',
    direccion: [defaultAddress?.street_line_1, defaultAddress?.street_line_2].filter(Boolean).join(', '),
    municipio: '',
    notas: '',
  });
  const [errors, setErrors] = useState<CheckoutErrors>({});

  const handleFieldChange = (name: keyof CheckoutFormState, value: string) => {
    setForm(f => ({ ...f, [name]: value }));
    setErrors(previous => ({ ...previous, [name]: undefined }));
    setSubmitError('');
  };

  const submit = async (confirm: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setSubmitError('');
    setErrors({});

    const payload: CheckoutOrderPayload = {
      delivery: {
        first_name: form.nombres.trim(),
        last_name: form.apellidos.trim(),
        document: form.cedula.trim(),
        phone: form.telefono.trim(),
        email: form.correo.trim(),
        street: form.direccion.trim(),
        municipality_id: form.municipio,
      },
      notes: form.notas.trim(),
      payment_method: 'wompi',
    };

    try {
      if (!confirm) {
        await axios.post('/api/checkout/validate-delivery', payload);
        setStep('summary');
        return;
      }

      const { order, checkout_url, checkout_widget } = await addOrder(payload);
      if (checkout_widget) {
        setWompi({ available: true, pending_order: order.order_number, checkout_url, checkout_widget });
        return;
      }
      window.location.assign(checkout_url ?? wompiResultUrl(order.order_number));
    } catch (error) {
      const response = isAxiosError<{ message?: string; errors?: Record<string, string[]> }>(error)
        ? error.response?.data
        : undefined;
      const fieldErrors: CheckoutErrors = {};
      for (const [field, messages] of Object.entries(response?.errors ?? {})) {
        if (fields[field]) fieldErrors[fields[field]] = messages[0];
      }

      if (Object.keys(fieldErrors).length > 0) {
        setErrors(fieldErrors);
        setStep('info');
      } else {
        setSubmitError(response?.message ?? 'No se pudo continuar con el pedido. Inténtalo de nuevo.');
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return {
    step, setStep, form, errors, handleFieldChange, submit, wompi, checkingWompi,
    municipalities, municipalitiesError, busy, submitError,
  };
}
