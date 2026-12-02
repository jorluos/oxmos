import { useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import { Field } from './CheckoutField';
import type { CheckoutFormState, CheckoutErrors, Municipalities } from './useCheckout';

interface CheckoutFormProps {
  form: CheckoutFormState;
  errors: CheckoutErrors;
  darkMode: boolean;
  municipalities: Municipalities | null;
  municipalitiesError: boolean;
  busy: boolean;
  submitError: string;
  onChange: (name: keyof CheckoutFormState, value: string) => void;
  onSubmit: () => void;
}

export function CheckoutForm({
  form, errors, darkMode, municipalities, municipalitiesError, busy, submitError, onChange, onSubmit,
}: CheckoutFormProps) {
  const [department, setDepartment] = useState(municipalities?.[form.municipio]?.[1] ?? '');
  const locationOptions = Object.entries(municipalities ?? {});
  const departments = [...new Set(locationOptions.map(([, location]) => location[1]))].sort((a, b) => a.localeCompare(b, 'es'));
  const cities = locationOptions.filter(([, location]) => location[1] === department)
    .sort(([, a], [, b]) => a[0].localeCompare(b[0], 'es'));
  const label = 'block text-xs tracking-wide uppercase mb-1.5 opacity-70';
  const input = `w-full border px-4 py-3 text-sm outline-none ${darkMode ? 'bg-black text-white border-white/20' : 'bg-white text-black border-black/20'}`;
  const field = { form, errors, darkMode, onChange };

  return (
    <form noValidate onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      onSubmit();
    }}>
      <fieldset disabled={busy} className="space-y-6">
        <h3 className={`border-b pb-3 ${darkMode ? 'border-white/10' : 'border-black/10'}`}>Datos de contacto</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field {...field} label="Nombres" name="nombres" autoComplete="given-name" maxLength={100} />
          <Field {...field} label="Apellidos" name="apellidos" autoComplete="family-name" maxLength={100} />
          <Field {...field} label="Número de cédula" name="cedula" inputMode="numeric" maxLength={10} />
          <Field {...field} label="Teléfono colombiano" name="telefono" type="tel" autoComplete="tel" maxLength={30} />
          <div className="sm:col-span-2">
            <Field {...field} label="Correo electrónico" name="correo" type="email" autoComplete="email" maxLength={254} />
          </div>
        </div>

        <h3 className={`border-b pb-3 pt-2 ${darkMode ? 'border-white/10' : 'border-black/10'}`}>Dirección de entrega</h3>
        <Field {...field} label="Dirección completa" name="direccion" autoComplete="street-address" maxLength={255}
          placeholder="Calle 12 # 34-56, apartamento 201 o vereda y finca" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="checkout-department" className={label}>Departamento *</label>
            <select id="checkout-department" value={department} disabled={!municipalities} required className={input}
              onChange={(event: ChangeEvent<HTMLSelectElement>) => {
                setDepartment(event.target.value);
                onChange('municipio', '');
              }}>
              <option value="">Selecciona el departamento</option>
              {departments.map(value => <option value={value} key={value}>{value}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="checkout-municipality" className={label}>Ciudad o municipio *</label>
            <select id="checkout-municipality" value={form.municipio} disabled={!department} required className={input}
              aria-invalid={Boolean(errors.municipio)} aria-describedby={errors.municipio ? 'checkout-municipality-error' : undefined}
              onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange('municipio', event.target.value)}>
              <option value="">Selecciona el municipio</option>
              {cities.map(([code, [city]]) => <option key={code} value={code}>{city}</option>)}
            </select>
            {errors.municipio && <p id="checkout-municipality-error" className="text-xs text-red-500 mt-1">{errors.municipio}</p>}
          </div>
        </div>

        <div>
          <label htmlFor="checkout-notes" className={label}>Notas adicionales</label>
          <textarea id="checkout-notes" value={form.notas} onChange={(event: ChangeEvent<HTMLTextAreaElement>) => onChange('notas', event.target.value)}
            maxLength={1000} rows={3} className={input} aria-invalid={Boolean(errors.notas)}
            aria-describedby={errors.notas ? 'checkout-notes-error' : undefined}
            placeholder="Barrio, instrucciones de entrega u otras referencias" />
          {errors.notas && <p id="checkout-notes-error" className="text-xs text-red-500 mt-1">{errors.notas}</p>}
        </div>
        {municipalitiesError && <p role="alert" className="text-sm">No pudimos cargar los municipios. Recarga la página e inténtalo de nuevo.</p>}
        {submitError && <p role="alert" className="text-sm text-red-500">{submitError}</p>}

        <button type="submit" disabled={!municipalities}
          className={`w-full py-4 text-sm tracking-widest uppercase flex items-center justify-center gap-2 disabled:opacity-50 ${darkMode ? 'bg-white text-black' : 'bg-black text-white'}`}>
          {busy ? 'Validando datos…' : 'Revisar pedido'} <ArrowRight size={16} />
        </button>
      </fieldset>
    </form>
  );
}
